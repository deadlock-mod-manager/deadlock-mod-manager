use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const API_URL: &str = "https://api.deadlock-api.com/v1/assets/heroes?language=english";
const CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
/// Versioned so older caches are never read: v1 lacks `image_url` and would pin
/// every hero to a Discord upload that may not exist, v2 lists disabled heroes.
const CACHE_FILENAME: &str = "hero_presence_cache_v3.json";
const IMAGE_BASE_URL: &str = "https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes";

/// Model folders (`models/heroes/<folder>/`) whose name differs from the hero's
/// class name. Hero data is keyed by class name only, so each hero is listed once
/// and an override applies whichever log line named the hero.
const MODEL_FOLDER_ALIASES: &[(&str, &str)] = &[
    ("abrams", "atlas"),
    ("archer", "orion"),
    ("atlas_detective", "atlas"),
    // Calico's presence key before keys became class names.
    ("cadence", "nano"),
    ("digger", "krill"),
    ("engineer", "forge"),
    ("geist", "ghost"),
    ("grey_talon", "orion"),
    ("ivy", "tengu"),
    ("mcginnis", "forge"),
    ("pocket", "synth"),
    ("prof_dynamo", "dynamo"),
    ("vindicta", "hornet"),
    ("vyper", "viper"),
];

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct HeroInfo {
    pub name: String,
    pub hideout_text: String,
    /// Square portrait from the assets API. Discord accepts an https URL as an
    /// image key, so heroes show up without an upload to the Discord app.
    #[serde(default)]
    pub image_url: Option<String>,
}

pub struct HeroDataStore {
    data: HashMap<String, HeroInfo>,
    cache_path: PathBuf,
}

impl HeroDataStore {
    pub fn new(cache_dir: &Path) -> Self {
        let mut data = HashMap::new();
        for (key, info) in fallback_heroes() {
            data.insert(key.to_string(), info);
        }
        Self {
            data,
            cache_path: cache_dir.join(CACHE_FILENAME),
        }
    }

    pub async fn load(&mut self) {
        if self.load_cached() {
            return;
        }
        self.fetch_from_api().await;
    }

    pub fn get(&self, codename: &str) -> Option<&HeroInfo> {
        self.data.get(&self.canonical_key(codename)?)
    }

    fn canonical_key(&self, codename: &str) -> Option<String> {
        let key = codename.to_lowercase();
        if self.data.contains_key(&key) {
            return Some(key);
        }
        MODEL_FOLDER_ALIASES
            .iter()
            .find(|(alias, _)| *alias == key)
            .map(|(_, class_name)| class_name.to_string())
            .filter(|class_name| self.data.contains_key(class_name))
    }

    pub fn heroes(&self) -> Vec<(String, String)> {
        let mut heroes = self
            .data
            .iter()
            .map(|(codename, info)| (codename.clone(), info.name.clone()))
            .collect::<Vec<_>>();
        heroes.sort_by(|a, b| a.1.cmp(&b.1));
        heroes
    }

    pub fn display_name(&self, codename: &str) -> String {
        if let Some(info) = self.get(codename) {
            return info.name.clone();
        }
        codename.replace('_', " ")
    }

    pub fn portrait_url(&self, codename: &str, is_transformed: bool) -> Option<String> {
        if is_transformed && self.canonical_key(codename)? == "werewolf" {
            return Some(format!("{IMAGE_BASE_URL}/werewolf_wolf_card.png"));
        }
        self.get(codename)?.image_url.clone()
    }

    pub fn hideout_text(&self, codename: &str) -> String {
        if let Some(info) = self.get(codename)
            && !info.hideout_text.is_empty()
            && info.hideout_text != "In the Hideout"
        {
            return info.hideout_text.clone();
        }
        "In the Hideout".to_string()
    }

    pub fn normalize_codename(&self, codename: &str) -> String {
        let normalized = codename.to_lowercase().replace("hero_", "");
        if let Some(key) = self.canonical_key(&normalized) {
            return key;
        }

        let parts = normalized.split('_').collect::<Vec<_>>();
        for i in (1..parts.len()).rev() {
            let candidate = parts[..i].join("_");
            if let Some(key) = self.canonical_key(&candidate) {
                return key;
            }
        }

        if let Some(first) = parts.first()
            && parts.len() > 1
        {
            return first.to_string();
        }

        normalized
    }

    /// Returns false when there is no usable cache, which leaves the built-in heroes.
    pub fn load_cached(&mut self) -> bool {
        if !self.cache_path.exists() {
            return false;
        }
        let Ok(metadata) = std::fs::metadata(&self.cache_path) else {
            return false;
        };
        let age = metadata
            .modified()
            .ok()
            .and_then(|m| SystemTime::now().duration_since(m).ok())
            .unwrap_or(Duration::MAX);

        if age > CACHE_TTL {
            log::debug!(
                "Hero cache is stale ({:.0}h old), refreshing.",
                age.as_secs_f64() / 3600.0
            );
            return false;
        }

        match std::fs::read_to_string(&self.cache_path) {
            Ok(content) => match serde_json::from_str::<HashMap<String, HeroInfo>>(&content) {
                Ok(cached) if !cached.is_empty() => {
                    for (key, info) in &cached {
                        self.data.insert(key.clone(), info.clone());
                    }
                    log::debug!("Loaded cached hero data heroes={}", cached.len());
                    true
                }
                _ => false,
            },
            Err(_) => false,
        }
    }

    async fn fetch_from_api(&mut self) {
        let client = match reqwest::Client::builder().timeout(REQUEST_TIMEOUT).build() {
            Ok(client) => client,
            Err(error) => {
                log::warn!("Using fallback hero data after HTTP client setup failed error={error}");
                return;
            }
        };

        let response = match client.get(API_URL).send().await {
            Ok(resp) => resp,
            Err(e) => {
                log::warn!("Hero API unavailable, using fallback data: {e}");
                return;
            }
        };

        let status = response.status().as_u16();
        let heroes: Vec<serde_json::Value> = match response.json().await {
            Ok(h) => h,
            Err(e) => {
                log::warn!(
                    "Using fallback hero data after invalid API response status={status} error={e}"
                );
                return;
            }
        };

        let mut parsed: HashMap<String, HeroInfo> = HashMap::new();
        for hero in &heroes {
            let class_name = hero
                .get("class_name")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let name = hero.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let hideout_text = hero
                .get("hideout_rich_presence")
                .and_then(|v| v.as_str())
                .unwrap_or("In the Hideout");

            let image_url = hero
                .get("images")
                .and_then(|images| images.get("icon_image_small"))
                .and_then(|v| v.as_str())
                .map(str::to_string);

            let disabled = hero
                .get("disabled")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            if class_name.is_empty() || name.is_empty() || disabled {
                continue;
            }

            let codename = class_name.strip_prefix("hero_").unwrap_or(class_name);
            parsed.insert(
                codename.to_string(),
                HeroInfo {
                    name: name.to_string(),
                    hideout_text: hideout_text.to_string(),
                    image_url,
                },
            );
        }

        if !parsed.is_empty() {
            log::info!(
                "Refreshed hero data heroes={} status={status}",
                parsed.len()
            );
            for (key, info) in &parsed {
                self.data.insert(key.clone(), info.clone());
            }
            self.save_cache(&parsed);
        } else {
            log::warn!(
                "Using fallback hero data because the API returned no usable heroes status={status} entries={}",
                heroes.len()
            );
        }
    }

    fn save_cache(&self, data: &HashMap<String, HeroInfo>) {
        if let Some(parent) = self.cache_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        match serde_json::to_string_pretty(data) {
            Ok(json) => {
                if let Err(e) = std::fs::write(&self.cache_path, json) {
                    log::warn!("Could not save hero cache: {e}");
                }
            }
            Err(e) => log::warn!("Could not serialize hero cache: {e}"),
        }
    }
}

fn hero(name: &str, hideout_text: &str, image: Option<&str>) -> HeroInfo {
    HeroInfo {
        name: name.to_string(),
        hideout_text: hideout_text.to_string(),
        image_url: image.map(|stem| format!("{IMAGE_BASE_URL}/{stem}_sm.png")),
    }
}

/// Used only until the first API response or cache load.
fn fallback_heroes() -> Vec<(&'static str, HeroInfo)> {
    vec![
        (
            "inferno",
            hero("Infernus", "In the Hideout", Some("inferno")),
        ),
        (
            "gigawatt",
            hero("Seven", "In the Hideout", Some("gigawatt")),
        ),
        ("hornet", hero("Vindicta", "In the Hideout", Some("hornet"))),
        (
            "ghost",
            hero(
                "Lady Geist",
                "Being Fabulous in the Hideout",
                Some("spectre"),
            ),
        ),
        (
            "atlas",
            hero("Abrams", "Investigating the Hideout", Some("bull")),
        ),
        ("wraith", hero("Wraith", "In the Hideout", Some("wraith"))),
        (
            "forge",
            hero("McGinnis", "Tinkering in the Hideout", Some("engineer")),
        ),
        ("dynamo", hero("Dynamo", "In the Hideout", Some("sumo"))),
        ("haze", hero("Haze", "In the Hideout", Some("haze"))),
        ("kelvin", hero("Kelvin", "In the Hideout", Some("kelvin"))),
        ("lash", hero("Lash", "In the Hideout", Some("lash"))),
        ("bebop", hero("Bebop", "In the Hideout", Some("bebop"))),
        ("shiv", hero("Shiv", "In the Hideout", Some("shiv"))),
        (
            "viscous",
            hero("Viscous", "In the Hideout", Some("viscous")),
        ),
        ("warden", hero("Warden", "In the Hideout", Some("warden"))),
        ("yamato", hero("Yamato", "In the Hideout", Some("yamato"))),
        (
            "orion",
            hero("Grey Talon", "Mourning in the Hideout", Some("archer")),
        ),
        (
            "krill",
            hero("Mo & Krill", "Relaxing in the Hideout", Some("digger")),
        ),
        (
            "synth",
            hero("Pocket", "Sulking in the Hideout", Some("synth")),
        ),
        ("chrono", hero("Paradox", "In the Hideout", Some("chrono"))),
        ("astro", hero("Holliday", "In the Hideout", Some("astro"))),
        ("nano", hero("Calico", "In the Hideout", Some("nano"))),
        (
            "werewolf",
            hero("Silver", "In the Hideout", Some("werewolf")),
        ),
        (
            "magician",
            hero("Sinclair", "In the Hideout", Some("magician")),
        ),
        (
            "tengu",
            hero(
                "Ivy",
                "Wishing the Arroyos were in the Hideout",
                Some("tengu"),
            ),
        ),
        ("mirage", hero("Mirage", "In the Hideout", Some("mirage"))),
        ("viper", hero("Vyper", "In the Hideout", Some("kali"))),
        (
            "vampirebat",
            hero("Mina", "Grabbing A Bite In The Hideout", Some("vampirebat")),
        ),
        (
            "drifter",
            hero("Drifter", "Prowling In The Hideout", Some("drifter")),
        ),
        (
            "priest",
            hero(
                "Venator",
                "Blessing Ammunition In The Hideout",
                Some("priest"),
            ),
        ),
        (
            "frank",
            hero("Victor", "Brooding In The Hideout", Some("frank")),
        ),
        (
            "bookworm",
            hero("Paige", "Reading In The Hideout", Some("bookworm")),
        ),
        (
            "doorman",
            hero(
                "The Doorman",
                "At Your Service In The Hideout",
                Some("doorman"),
            ),
        ),
        (
            "punkgoat",
            hero("Billy", "Ranting In The Hideout", Some("punkgoat")),
        ),
        (
            "necro",
            hero(
                "Graves",
                "Playing With The Dead In The Hideout",
                Some("necro"),
            ),
        ),
        (
            "fencer",
            hero(
                "Apollo",
                "Striving Towards Perfection In The Hideout",
                Some("fencer"),
            ),
        ),
        (
            "familiar",
            hero(
                "Rem",
                "Having Sweet Dreams In The Hideout",
                Some("familiar"),
            ),
        ),
        (
            "unicorn",
            hero(
                "Celeste",
                "Cleaning Up Glitter In The Hideout",
                Some("unicorn"),
            ),
        ),
        (
            "deadpack",
            hero(
                "Deadman Danny",
                "Testing Fine Fairfax Products In The Hideout",
                Some("deadpack"),
            ),
        ),
        (
            "ratking",
            hero(
                "Rat King",
                "Wishing The Hideout Was On Long Island",
                Some("ratking"),
            ),
        ),
        (
            "chessmaster",
            hero(
                "Solomon",
                "Planning Moves In The Hideout",
                Some("chessmaster"),
            ),
        ),
        (
            "baba",
            hero("Baba", "Hating Mildred In The Hideout", Some("baba")),
        ),
        (
            "artist",
            hero("Violet", "Painting In The Hideout", Some("artist")),
        ),
        (
            "nurse",
            hero(
                "Nurse Harrow",
                "Conducting Rounds In The Hideout",
                Some("nurse"),
            ),
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::HeroDataStore;
    use std::path::Path;

    #[test]
    fn normalizes_hero_variant_suffixes_to_known_heroes() {
        let store = HeroDataStore::new(Path::new("."));

        assert_eq!(
            store.normalize_codename("hero_gigawatt_prisoner"),
            "gigawatt"
        );
        assert_eq!(store.normalize_codename("mirage_v2"), "mirage");
    }

    #[test]
    fn includes_archer_fallback_alias() {
        let store = HeroDataStore::new(Path::new("."));

        assert_eq!(store.display_name("archer"), "Grey Talon");
        assert_eq!(store.normalize_codename("archer_v2"), "orion");
        assert_eq!(
            store.portrait_url("archer", false).as_deref(),
            Some(
                "https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/archer_sm.png"
            )
        );
    }

    #[test]
    fn lists_each_fallback_hero_once() {
        let store = HeroDataStore::new(Path::new("."));
        let mut names = store
            .heroes()
            .into_iter()
            .map(|(_, name)| name)
            .collect::<Vec<_>>();
        let total = names.len();
        names.dedup();

        assert_eq!(names.len(), total);
        assert!(names.iter().any(|name| name == "Celeste"));
    }

    #[test]
    fn knows_the_city_never_sleeps_heroes_without_the_api() {
        let store = HeroDataStore::new(Path::new("."));

        assert_eq!(store.display_name("ratking"), "Rat King");
        assert_eq!(store.display_name("deadpack"), "Deadman Danny");
        assert_eq!(store.normalize_codename("hero_chessmaster"), "chessmaster");
        assert_eq!(store.display_name("nurse"), "Nurse Harrow");
    }
}
