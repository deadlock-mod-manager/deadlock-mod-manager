use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(default, rename_all = "camelCase")]
pub struct PresenceBuildConfig {
    pub setup: PresenceSetup,
    /// Leaves out the party count, both Discord's "(3 of 6)" and the built-in
    /// "Party of 3" text. Templates are still rendered as written.
    pub hide_party_size: bool,
    pub mod_count: u32,
    pub profile_name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(default, rename_all = "camelCase")]
pub struct PresenceSetup {
    pub phases: PresencePhases,
    pub hero_overrides: HashMap<String, PresencePhases>,
    pub buttons: Vec<PresenceButton>,
    pub member_list_text: MemberListText,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(default, rename_all = "camelCase")]
pub struct PresencePhases {
    pub main_menu: PresencePhaseSettings,
    pub solo_hideout: PresencePhaseSettings,
    pub party_hideout: PresencePhaseSettings,
    pub in_queue: PresencePhaseSettings,
    pub solo_match: PresencePhaseSettings,
    pub party_match: PresencePhaseSettings,
    pub post_match: PresencePhaseSettings,
    pub spectating: PresencePhaseSettings,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub enum PresencePhaseKey {
    MainMenu,
    SoloHideout,
    PartyHideout,
    InQueue,
    SoloMatch,
    PartyMatch,
    PostMatch,
    Spectating,
}

impl PresencePhases {
    pub fn get(&self, key: PresencePhaseKey) -> &PresencePhaseSettings {
        match key {
            PresencePhaseKey::MainMenu => &self.main_menu,
            PresencePhaseKey::SoloHideout => &self.solo_hideout,
            PresencePhaseKey::PartyHideout => &self.party_hideout,
            PresencePhaseKey::InQueue => &self.in_queue,
            PresencePhaseKey::SoloMatch => &self.solo_match,
            PresencePhaseKey::PartyMatch => &self.party_match,
            PresencePhaseKey::PostMatch => &self.post_match,
            PresencePhaseKey::Spectating => &self.spectating,
        }
    }
}

/// Empty text and `PresenceImage::Default` fall back to the all-heroes settings,
/// then to the built-in status.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(default, rename_all = "camelCase")]
pub struct PresencePhaseSettings {
    pub details: String,
    pub state: String,
    pub large_image: PresenceImage,
    pub large_text: String,
    pub small_image: PresenceImage,
    pub small_text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/")]
#[serde(tag = "source", rename_all = "camelCase")]
pub enum PresenceImage {
    #[default]
    Default,
    Hero,
    Logo,
    /// Only the small image can be left out.
    None,
    Link {
        url: String,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/")]
#[serde(default)]
pub struct PresenceButton {
    pub label: String,
    pub url: String,
}

/// The line Discord shows after "Playing" under the player's name.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, TS, PartialEq, Eq)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub enum MemberListText {
    #[default]
    Name,
    Details,
    State,
}
