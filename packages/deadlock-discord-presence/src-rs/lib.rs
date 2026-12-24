pub mod config;
mod discord;
mod patterns;

pub mod hero_data;
pub mod log_parser;
pub mod presence_builder;
pub mod state;
pub mod watcher;

pub use config::{
    MemberListText, PresenceBuildConfig, PresenceButton, PresenceImage, PresencePhaseKey,
    PresencePhaseSettings, PresencePhases, PresenceSetup,
};
pub use discord::{DiscordActivity, DiscordError, DiscordPresenceState};
pub use hero_data::{HeroDataStore, HeroInfo};
pub use log_parser::LogParser;
pub use presence_builder::{build_presence, preview_presence};
pub use state::{GamePhase, GameState, MatchMode};
pub use watcher::{
    GameExitCallback, GamePresenceWatcher, GameRunningProbe, GameStateCallback, MatchEndCallback,
    PresencePhase, PresenceStatusCallback, SharedPresenceConfig, console_log_path, is_game_running,
};
