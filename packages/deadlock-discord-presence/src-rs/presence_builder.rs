use crate::DiscordActivity;
use crate::config::{
    MemberListText, PresenceBuildConfig, PresenceButton, PresenceImage, PresencePhaseKey,
    PresencePhaseSettings,
};
use crate::hero_data::HeroDataStore;
use crate::state::{GamePhase, GameState, MatchMode};
use std::hash::{DefaultHasher, Hash, Hasher};

const LOGO_ASSET: &str = "deadlock_logo";
const LOGO_TEXT: &str = "Deadlock";
/// Discord prints this before the member list text.
const ACTIVITY_VERB: &str = "Playing ";
/// Discord rejects activities whose text is shorter.
const MIN_TEXT_LEN: usize = 2;
const MAX_TEXT_LEN: usize = 128;
const MAX_BUTTONS: usize = 2;
const MAX_BUTTON_LABEL_LEN: usize = 32;
const MAX_BUTTON_LINK_LEN: usize = 512;
const MAX_IMAGE_LINK_LEN: usize = 300;
const RANDOM_OPEN: &str = "{random:";
const PREVIEW_PARTY_SIZE: u32 = 3;

/// `random_seed` picks the `{random:a|b}` choices, so the same seed always gives
/// the same text.
pub fn build_presence(
    state: &GameState,
    hero_store: &HeroDataStore,
    config: &PresenceBuildConfig,
    random_seed: u64,
) -> Option<DiscordActivity> {
    let phase = phase_key(state)?;
    let hero = state.hero_key.as_deref().map(|key| Hero {
        name: hero_store.display_name(key),
        portrait: hero_store.portrait_url(key, state.is_transformed),
    });
    let hero_presence = state
        .hero_key
        .as_deref()
        .map(|key| hero_store.hideout_text(key))
        .unwrap_or_else(|| "In the Hideout".to_string());
    let party_max = state.match_mode.max_party_size();
    let party_count = state.party_size.min(party_max);
    let shown_party = (state.in_party() && !config.hide_party_size).then_some(party_count);

    let context = TemplateContext {
        hero: hero.as_ref().map_or("", |hero| &hero.name),
        hero_presence: &hero_presence,
        mode: state.match_mode.display_text(),
        party_size: party_count,
        party_max,
        mod_count: config.mod_count,
        profile_name: &config.profile_name,
        random_seed,
    };
    let (default_details, default_state) = default_lines(state, &context, shown_party);
    let layers = settings_layers(state, phase, config, hero_store);

    let mut details = custom_text(&layers, |s| &s.details, &context).or(default_details);
    let mut state_text = custom_text(&layers, |s| &s.state, &context).or(default_state);
    let member_list_text = match config.setup.member_list_text {
        MemberListText::Details if details.is_some() => MemberListText::Details,
        MemberListText::State if state_text.is_some() => MemberListText::State,
        _ => MemberListText::Name,
    };
    match member_list_text {
        MemberListText::Name => {}
        MemberListText::Details => drop_verb(&mut details),
        MemberListText::State => drop_verb(&mut state_text),
    }

    let logo = || Some(ShownImage::new(LOGO_ASSET, Some(LOGO_TEXT)));
    let portrait = || {
        let hero = hero.as_ref()?;
        Some(ShownImage::new(hero.portrait.as_deref()?, Some(&hero.name)))
    };
    let shows_logo_only = matches!(
        phase,
        PresencePhaseKey::MainMenu | PresencePhaseKey::Spectating
    );
    let default_large = portrait().filter(|_| !shows_logo_only).or_else(logo);
    let default_small = match phase {
        PresencePhaseKey::SoloHideout
        | PresencePhaseKey::PartyHideout
        | PresencePhaseKey::Spectating => None,
        _ => portrait().and_then(|_| logo()),
    };
    let choose = |image: &PresenceImage| match image {
        PresenceImage::Default => None,
        PresenceImage::Hero => portrait().map(Some),
        PresenceImage::Logo => Some(logo()),
        PresenceImage::None => Some(None),
        PresenceImage::Link { url } => is_allowed_link(url, MAX_IMAGE_LINK_LEN)
            .then(|| Some(ShownImage::new(url.trim(), None))),
    };
    let large = layers
        .iter()
        .find_map(|layer| choose(&layer.large_image).flatten())
        .or(default_large);
    let small = layers
        .iter()
        .find_map(|layer| choose(&layer.small_image))
        .unwrap_or(default_small);

    let (large_image_key, large_image_text) =
        with_hover_text(large, custom_text(&layers, |s| &s.large_text, &context));
    let (small_image_key, small_image_text) =
        with_hover_text(small, custom_text(&layers, |s| &s.small_text, &context));

    Some(DiscordActivity {
        details,
        state: state_text,
        large_image_key,
        large_image_text,
        small_image_key,
        small_image_text,
        start_timestamp: start_time(state).map(|start| start as i64),
        party_size: shown_party.map(|count| [count as i32, party_max as i32]),
        buttons: allowed_buttons(&config.setup.buttons),
        member_list_text,
    })
}

/// The status as it would look in `phase`, without a start time.
pub fn preview_presence(
    phase: PresencePhaseKey,
    hero_key: &str,
    hero_store: &HeroDataStore,
    config: &PresenceBuildConfig,
) -> Option<DiscordActivity> {
    let mut state = GameState::new();
    // The game does not say whose hero is being watched.
    state.hero_key =
        (phase != PresencePhaseKey::Spectating).then(|| hero_store.normalize_codename(hero_key));
    state.match_mode = MatchMode::Unranked;
    state.phase = match phase {
        PresencePhaseKey::MainMenu => GamePhase::MainMenu,
        PresencePhaseKey::SoloHideout => GamePhase::Hideout,
        PresencePhaseKey::PartyHideout => GamePhase::PartyHideout,
        PresencePhaseKey::InQueue => GamePhase::InQueue,
        PresencePhaseKey::SoloMatch | PresencePhaseKey::PartyMatch => GamePhase::InMatch,
        PresencePhaseKey::PostMatch => GamePhase::PostMatch,
        PresencePhaseKey::Spectating => GamePhase::Spectating,
    };
    if matches!(
        phase,
        PresencePhaseKey::PartyHideout | PresencePhaseKey::PartyMatch
    ) {
        state.party_size = PREVIEW_PARTY_SIZE;
    }
    build_presence(&state, hero_store, config, 0)
}

pub(crate) fn phase_key(state: &GameState) -> Option<PresencePhaseKey> {
    Some(match state.phase {
        GamePhase::NotRunning => return None,
        GamePhase::MainMenu => PresencePhaseKey::MainMenu,
        GamePhase::Hideout => PresencePhaseKey::SoloHideout,
        GamePhase::PartyHideout => PresencePhaseKey::PartyHideout,
        GamePhase::InQueue => PresencePhaseKey::InQueue,
        GamePhase::MatchIntro | GamePhase::InMatch if state.in_party() => {
            PresencePhaseKey::PartyMatch
        }
        GamePhase::MatchIntro | GamePhase::InMatch => PresencePhaseKey::SoloMatch,
        GamePhase::PostMatch => PresencePhaseKey::PostMatch,
        GamePhase::Spectating => PresencePhaseKey::Spectating,
    })
}

struct Hero {
    name: String,
    portrait: Option<String>,
}

struct ShownImage {
    key: String,
    hover_text: Option<String>,
}

impl ShownImage {
    fn new(key: &str, hover_text: Option<&str>) -> Self {
        Self {
            key: key.to_string(),
            hover_text: hover_text.map(str::to_string),
        }
    }
}

fn with_hover_text(
    image: Option<ShownImage>,
    custom: Option<String>,
) -> (Option<String>, Option<String>) {
    image.map_or((None, None), |image| {
        (Some(image.key), custom.or(image.hover_text))
    })
}

fn default_lines(
    state: &GameState,
    context: &TemplateContext<'_>,
    shown_party: Option<u32>,
) -> (Option<String>, Option<String>) {
    let (details, state_text) = match state.phase {
        GamePhase::NotRunning => return (None, None),
        GamePhase::MainMenu => ("Main Menu".to_string(), None),
        GamePhase::Hideout => (
            context.hero_presence.to_string(),
            Some(format!("Playing Solo (1 of {})", context.party_max)),
        ),
        GamePhase::PartyHideout => (
            context.hero_presence.to_string(),
            shown_party.map(|count| format!("Party of {count}")),
        ),
        GamePhase::InQueue => (
            "Looking for Match...".to_string(),
            shown_party.map(|count| format!("In Queue {count}")),
        ),
        GamePhase::MatchIntro | GamePhase::InMatch => {
            let mode = context.mode;
            let hero = context.hero;
            match shown_party {
                Some(count) if hero.is_empty() => {
                    (mode.to_string(), Some(format!("Party of {count}")))
                }
                Some(count) => (format!("{mode}, {hero}"), Some(format!("Party of {count}"))),
                None => (
                    mode.to_string(),
                    (!hero.is_empty()).then(|| format!("Playing as {hero}")),
                ),
            }
        }
        GamePhase::PostMatch => ("Post-Match".to_string(), None),
        GamePhase::Spectating => ("Spectating a Match".to_string(), None),
    };
    (Some(details), state_text)
}

fn start_time(state: &GameState) -> Option<f64> {
    let phase_start = match state.phase {
        GamePhase::InQueue => state.queue_start_time,
        GamePhase::InMatch
            if !matches!(state.match_mode, MatchMode::Sandbox | MatchMode::Tutorial) =>
        {
            state.match_start_time
        }
        _ => None,
    };
    phase_start.or(state.session_start_time)
}

/// The hero's settings for this phase, if any, then the all-heroes ones.
fn settings_layers<'a>(
    state: &GameState,
    phase: PresencePhaseKey,
    config: &'a PresenceBuildConfig,
    hero_store: &HeroDataStore,
) -> Vec<&'a PresencePhaseSettings> {
    let overrides = &config.setup.hero_overrides;
    let hero_phases = state.hero_key.as_deref().and_then(|hero_key| {
        // Overrides saved before hero keys were class names use model folder names.
        overrides.get(hero_key).or_else(|| {
            overrides
                .iter()
                .find(|(key, _)| hero_store.normalize_codename(key) == hero_key)
                .map(|(_, phases)| phases)
        })
    });
    hero_phases
        .into_iter()
        .chain([&config.setup.phases])
        .map(|phases| phases.get(phase))
        .collect()
}

fn custom_text(
    layers: &[&PresencePhaseSettings],
    field: impl Fn(&PresencePhaseSettings) -> &String,
    context: &TemplateContext<'_>,
) -> Option<String> {
    layers
        .iter()
        .map(|layer| context.render(field(layer)))
        .find(|text| text.chars().count() >= MIN_TEXT_LEN)
}

fn drop_verb(line: &mut Option<String>) {
    if let Some(text) = line
        && let Some(rest) = text.strip_prefix(ACTIVITY_VERB)
        && rest.chars().count() >= MIN_TEXT_LEN
    {
        *text = rest.to_string();
    }
}

fn is_allowed_link(url: &str, max_len: usize) -> bool {
    let url = url.trim();
    url.chars().count() <= max_len
        && !url.contains(char::is_whitespace)
        && url
            .strip_prefix("https://")
            .is_some_and(|rest| !rest.is_empty())
}

fn allowed_buttons(buttons: &[PresenceButton]) -> Vec<PresenceButton> {
    buttons
        .iter()
        .map(|button| PresenceButton {
            label: button.label.trim().to_string(),
            url: button.url.trim().to_string(),
        })
        .filter(|button| {
            (1..=MAX_BUTTON_LABEL_LEN).contains(&button.label.chars().count())
                && is_allowed_link(&button.url, MAX_BUTTON_LINK_LEN)
        })
        .take(MAX_BUTTONS)
        .collect()
}

struct TemplateContext<'a> {
    hero: &'a str,
    hero_presence: &'a str,
    mode: &'a str,
    party_size: u32,
    party_max: u32,
    mod_count: u32,
    profile_name: &'a str,
    random_seed: u64,
}

impl TemplateContext<'_> {
    fn render(&self, template: &str) -> String {
        let filled = template
            .replace("{heroPresence}", self.hero_presence)
            .replace("{hero}", self.hero)
            .replace("{mode}", self.mode)
            .replace("{partySize}", &self.party_size.to_string())
            .replace("{partyMax}", &self.party_max.to_string())
            .replace("{modCount}", &self.mod_count.to_string())
            .replace("{profile}", self.profile_name);
        pick_random(&filled, self.random_seed)
            .trim()
            .chars()
            .take(MAX_TEXT_LEN)
            .collect()
    }
}

fn pick_random(text: &str, seed: u64) -> String {
    let mut picked = String::new();
    let mut rest = text;
    let mut position = 0_usize;
    while let Some(start) = rest.find(RANDOM_OPEN) {
        let after = &rest[start + RANDOM_OPEN.len()..];
        let Some(end) = after.find('}') else {
            break;
        };
        picked.push_str(&rest[..start]);
        let choices = after[..end].split('|').collect::<Vec<_>>();
        let mut hasher = DefaultHasher::new();
        (seed, position).hash(&mut hasher);
        position += 1;
        picked.push_str(choices[(hasher.finish() % choices.len() as u64) as usize].trim());
        rest = &after[end + 1..];
    }
    picked + rest
}

#[cfg(test)]
mod tests {
    use super::{build_presence, preview_presence};
    use crate::DiscordActivity;
    use crate::config::{
        MemberListText, PresenceBuildConfig, PresenceButton, PresenceImage, PresencePhaseKey,
        PresencePhases,
    };
    use crate::hero_data::HeroDataStore;
    use crate::state::{GamePhase, GameState, MatchMode};
    use std::path::Path;

    fn default_config() -> PresenceBuildConfig {
        PresenceBuildConfig::default()
    }

    fn preview(phase: PresencePhaseKey, config: &PresenceBuildConfig) -> DiscordActivity {
        preview_presence(phase, "hornet", &HeroDataStore::new(Path::new(".")), config)
            .expect("presence should be built")
    }

    fn link(url: &str) -> PresenceImage {
        PresenceImage::Link {
            url: url.to_string(),
        }
    }

    #[test]
    fn includes_discord_party_size_when_in_party() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.phase = GamePhase::PartyHideout;
        state.party_size = 3;

        let presence = build_presence(&state, &hero_store, &default_config(), 0)
            .expect("presence should be built");

        assert_eq!(presence.party_size, Some([3, 6]));
    }

    #[test]
    fn caps_discord_party_size_at_four_in_street_brawl() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.set_party_size(6);
        state.start_match(MatchMode::StreetBrawl);

        let presence = build_presence(&state, &hero_store, &default_config(), 0)
            .expect("presence should be built");

        assert_eq!(presence.party_size, Some([4, 4]));
        assert_eq!(presence.state.as_deref(), Some("Party of 4"));
    }

    #[test]
    fn hides_party_size_in_a_party_match_when_asked() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let config = PresenceBuildConfig {
            hide_party_size: true,
            ..Default::default()
        };
        let mut state = GameState::new();
        state.set_hero("abrams");
        state.set_party_size(3);
        state.start_match(MatchMode::Ranked);

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(presence.party_size, None);
        assert_eq!(presence.state.as_deref(), Some("Playing as Abrams"));
    }

    #[test]
    fn omits_discord_party_size_when_solo() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.phase = GamePhase::Hideout;

        let presence = build_presence(&state, &hero_store, &default_config(), 0)
            .expect("presence should be built");

        assert_eq!(presence.party_size, None);
    }

    #[test]
    fn builds_main_menu_presence() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.phase = GamePhase::MainMenu;

        let presence = build_presence(&state, &hero_store, &default_config(), 0)
            .expect("presence should be built");

        assert_eq!(presence.details.as_deref(), Some("Main Menu"));
        assert_eq!(presence.large_image_key.as_deref(), Some("deadlock_logo"));
    }

    #[test]
    fn labels_the_hero_portrait_with_the_hero_name() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.set_hero("abrams");
        state.start_match(MatchMode::Ranked);

        let presence = build_presence(&state, &hero_store, &default_config(), 0)
            .expect("presence should be built");

        assert_eq!(presence.large_image_text.as_deref(), Some("Abrams"));
        assert_eq!(presence.small_image_key.as_deref(), Some("deadlock_logo"));
        assert_eq!(presence.small_image_text.as_deref(), Some("Deadlock"));
    }

    #[test]
    fn renders_custom_hideout_template_with_api_fallback_context() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = PresenceBuildConfig::default();
        config.setup.phases.solo_hideout.details = "{hero}: {heroPresence}".to_string();
        config.setup.phases.solo_hideout.state = "Solo {partySize}/{partyMax}".to_string();

        let mut state = GameState::new();
        state.phase = GamePhase::Hideout;
        state.set_hero("geist");

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(
            presence.details.as_deref(),
            Some("Lady Geist: Being Fabulous in the Hideout")
        );
        assert_eq!(presence.state.as_deref(), Some("Solo 1/6"));
    }

    #[test]
    fn empty_templates_preserve_defaults() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = PresenceBuildConfig::default();
        config.setup.phases.solo_hideout.details = "   ".to_string();

        let mut state = GameState::new();
        state.phase = GamePhase::Hideout;
        state.set_hero("geist");

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(
            presence.details.as_deref(),
            Some("Being Fabulous in the Hideout")
        );
    }

    #[test]
    fn applies_hero_template_overrides_with_global_fallback() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = PresenceBuildConfig::default();
        config.setup.phases.solo_hideout.details = "Global {hero}".to_string();
        config.setup.phases.solo_hideout.state = "Global {partyMax}".to_string();

        let mut hero_templates = PresencePhases::default();
        hero_templates.solo_hideout.details = "Hero {heroPresence}".to_string();
        config
            .setup
            .hero_overrides
            .insert("geist".to_string(), hero_templates);

        let mut state = GameState::new();
        state.phase = GamePhase::Hideout;
        state.set_hero("geist");

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(
            presence.details.as_deref(),
            Some("Hero Being Fabulous in the Hideout")
        );
        assert_eq!(presence.state.as_deref(), Some("Global 6"));
    }

    #[test]
    fn applies_overrides_saved_under_a_legacy_hero_key() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = PresenceBuildConfig::default();
        let mut hero_templates = PresencePhases::default();
        hero_templates.solo_hideout.details = "Calico override".to_string();
        config
            .setup
            .hero_overrides
            .insert("cadence".to_string(), hero_templates);

        let mut state = GameState::new();
        state.phase = GamePhase::Hideout;
        state.set_hero(&hero_store.normalize_codename("hero_nano"));

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(presence.details.as_deref(), Some("Calico override"));
    }

    #[test]
    fn renders_match_templates_by_party_variant() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = PresenceBuildConfig::default();
        config.setup.phases.party_match.details = "{mode} with {hero}".to_string();
        config.setup.phases.party_match.state = "Party {partySize}/{partyMax}".to_string();

        let mut state = GameState::new();
        state.set_hero("abrams");
        state.set_party_size(4);
        state.start_match(MatchMode::Ranked);

        let presence =
            build_presence(&state, &hero_store, &config, 0).expect("presence should be built");

        assert_eq!(
            presence.details.as_deref(),
            Some("Playing Ranked (6v6) with Abrams")
        );
        assert_eq!(presence.state.as_deref(), Some("Party 4/6"));
    }

    #[test]
    fn images_fall_back_from_the_hero_to_all_heroes_to_the_default() {
        let mut config = default_config();
        let phase = &mut config.setup.phases.solo_match;
        phase.large_image = link("https://example.com/all.gif");
        phase.small_image = PresenceImage::None;
        let mut hero = PresencePhases::default();
        hero.solo_match.large_image = link("http://example.com/not-https.png");
        hero.solo_match.large_text = "Art by me".to_string();
        config
            .setup
            .hero_overrides
            .insert("hornet".to_string(), hero);

        let presence = preview(PresencePhaseKey::SoloMatch, &config);
        assert_eq!(
            presence.large_image_key.as_deref(),
            Some("https://example.com/all.gif")
        );
        assert_eq!(presence.large_image_text.as_deref(), Some("Art by me"));
        assert_eq!(presence.small_image_key, None);

        config.setup.phases.solo_match.large_image = PresenceImage::Default;
        let presence = preview(PresencePhaseKey::SoloMatch, &config);
        assert_eq!(
            presence.large_image_key,
            HeroDataStore::new(Path::new(".")).portrait_url("hornet", false)
        );
    }

    #[test]
    fn leaves_out_what_discord_would_reject() {
        let button = |label: &str, url: &str| PresenceButton {
            label: label.to_string(),
            url: url.to_string(),
        };
        let mut config = default_config();
        config.setup.phases.main_menu.details = "x".to_string();
        config.setup.buttons = vec![
            button("", "https://example.com"),
            button("Script", "javascript:alert(1)"),
            button(&"x".repeat(33), "https://example.com"),
            button("One", "https://example.com/1"),
            button("Two", "https://example.com/2"),
            button("Three", "https://example.com/3"),
        ];

        let presence = preview(PresencePhaseKey::MainMenu, &config);
        assert_eq!(presence.details.as_deref(), Some("Main Menu"));
        assert_eq!(
            presence.buttons,
            [
                button("One", "https://example.com/1"),
                button("Two", "https://example.com/2"),
            ]
        );
    }

    #[test]
    fn random_text_only_changes_with_the_seed() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut config = default_config();
        config.setup.phases.main_menu.details = "{modCount} {random:aa|bb|cc} on {profile}".into();
        config.profile_name = "Ranked".to_string();
        let mut state = GameState::new();
        state.enter_main_menu();
        let mut details = |mod_count, seed| {
            config.mod_count = mod_count;
            build_presence(&state, &hero_store, &config, seed)
                .and_then(|presence| presence.details)
                .expect("details should be built")
        };

        assert_eq!(details(1, 7).replacen('1', "2", 1), details(2, 7));
        let seen = (0..64)
            .map(|seed| details(1, seed))
            .collect::<std::collections::BTreeSet<_>>();
        assert_eq!(
            seen.into_iter().collect::<Vec<_>>(),
            ["1 aa on Ranked", "1 bb on Ranked", "1 cc on Ranked"]
        );
    }

    #[test]
    fn member_list_text_does_not_repeat_discords_verb() {
        let mut config = default_config();
        config.setup.member_list_text = MemberListText::Details;
        let presence = preview(PresencePhaseKey::SoloMatch, &config);
        assert_eq!(presence.details.as_deref(), Some("Standard (6v6)"));
        assert_eq!(presence.state.as_deref(), Some("Playing as Vindicta"));

        config.setup.member_list_text = MemberListText::State;
        let presence = preview(PresencePhaseKey::MainMenu, &config);
        assert_eq!(presence.member_list_text, MemberListText::Name);
    }

    #[test]
    fn shows_silver_as_a_wolf_only_while_transformed() {
        let hero_store = HeroDataStore::new(Path::new("."));
        let mut state = GameState::new();
        state.set_hero("werewolf");
        state.start_match(MatchMode::Ranked);
        let mut portrait = |is_transformed| {
            state.is_transformed = is_transformed;
            build_presence(&state, &hero_store, &default_config(), 0)
                .and_then(|presence| presence.large_image_key)
                .expect("Silver should have a portrait")
        };

        assert!(portrait(false).ends_with("/werewolf_sm.png"));
        assert!(portrait(true).ends_with("/werewolf_wolf_card.png"));
    }
}
