use crate::config::{MemberListText, PresenceButton};
use discord_rich_presence::{DiscordIpc, DiscordIpcClient, activity};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

const APPLICATION_ID: &str = "1498796149581152358";
const REPLY_TIMEOUT: Duration = Duration::from_secs(5);

const OP_HANDSHAKE: u8 = 0;
const OP_FRAME: u8 = 1;
const OP_CLOSE: u8 = 2;
const OP_PING: u8 = 3;
const OP_PONG: u8 = 4;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[ts(export, export_to = "../src/generated/", rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct DiscordActivity {
    pub details: Option<String>,
    pub state: Option<String>,
    pub large_image_key: Option<String>,
    pub large_image_text: Option<String>,
    pub small_image_key: Option<String>,
    pub small_image_text: Option<String>,
    #[ts(type = "number | null")]
    pub start_timestamp: Option<i64>,
    pub party_size: Option<[i32; 2]>,
    pub buttons: Vec<PresenceButton>,
    pub member_list_text: MemberListText,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DiscordError {
    #[error("Discord connection failed: {0}")]
    Connection(String),
    #[error("Discord rejected the activity: {0}")]
    Rejected(String),
    #[error("Discord did not answer in time")]
    TimedOut,
}

impl From<discord_rich_presence::error::Error> for DiscordError {
    fn from(error: discord_rich_presence::error::Error) -> Self {
        Self::Connection(error.to_string())
    }
}

trait Frames {
    fn send_frame(&mut self, data: Value, opcode: u8) -> Result<(), DiscordError>;
    fn receive_frame(&mut self) -> Result<(u32, Value), DiscordError>;
}

impl Frames for DiscordIpcClient {
    fn send_frame(&mut self, data: Value, opcode: u8) -> Result<(), DiscordError> {
        Ok(self.send(data, opcode)?)
    }

    fn receive_frame(&mut self) -> Result<(u32, Value), DiscordError> {
        Ok(self.recv()?)
    }
}

type Slot = Option<DiscordIpcClient>;

#[derive(Default)]
struct Inner {
    connection: Slot,
    /// A call that outlived its timeout. Pipe reads cannot be cancelled, so no
    /// new call starts until this one returns.
    stalled: Option<JoinHandle<()>>,
}

#[derive(Clone, Default)]
pub struct DiscordPresenceState {
    inner: Arc<Mutex<Inner>>,
}

impl DiscordPresenceState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Connects when needed and returns once Discord has accepted the activity.
    pub async fn set_activity(&self, activity: DiscordActivity) -> Result<(), DiscordError> {
        self.run(move |slot| {
            let was_connected = slot.is_some();
            match send_connected(slot, &activity) {
                Err(DiscordError::Connection(_)) if was_connected => {
                    *slot = None;
                    send_connected(slot, &activity)
                }
                result => result,
            }
        })
        .await
    }

    pub async fn clear_activity(&self) -> Result<(), DiscordError> {
        self.run(|slot| match slot.as_mut() {
            Some(client) => request_activity(client, Value::Null),
            None => Ok(()),
        })
        .await
    }

    pub async fn disconnect(&self) -> Result<(), DiscordError> {
        self.run(|slot| match slot.take() {
            Some(mut client) => {
                let cleared = request_activity(&mut client, Value::Null);
                client.close()?;
                cleared
            }
            None => Ok(()),
        })
        .await
    }

    async fn run<F>(&self, call: F) -> Result<(), DiscordError>
    where
        F: FnOnce(&mut Slot) -> Result<(), DiscordError> + Send + 'static,
    {
        let mut inner = self.inner.lock().await;
        if inner
            .stalled
            .as_ref()
            .is_some_and(|task| !task.is_finished())
        {
            return Err(DiscordError::TimedOut);
        }
        inner.stalled = None;

        let mut slot = inner.connection.take();
        let (reply, answer) = tokio::sync::oneshot::channel();
        let task = tokio::task::spawn_blocking(move || {
            let result = call(&mut slot);
            if matches!(result, Err(DiscordError::Connection(_))) {
                slot = None;
            }
            // The receiver is gone after a timeout, which drops the connection.
            let _ = reply.send((slot, result));
        });

        match tokio::time::timeout(REPLY_TIMEOUT, answer).await {
            Ok(Ok((slot, result))) => {
                inner.connection = slot;
                result
            }
            Ok(Err(_)) => Err(DiscordError::Connection("the call was dropped".to_string())),
            Err(_) => {
                inner.stalled = Some(task);
                Err(DiscordError::TimedOut)
            }
        }
    }
}

fn send_connected(slot: &mut Slot, activity: &DiscordActivity) -> Result<(), DiscordError> {
    let client = match slot {
        Some(client) => client,
        None => slot.insert(connect()?),
    };
    let payload = serde_json::to_value(to_payload(activity))
        .map_err(|error| DiscordError::Rejected(error.to_string()))?;
    request_activity(client, payload)
}

fn connect() -> Result<DiscordIpcClient, DiscordError> {
    let mut client = DiscordIpcClient::new(APPLICATION_ID);
    client.connect_ipc()?;
    handshake(&mut client)?;
    log::info!("Discord IPC connected");
    Ok(client)
}

fn handshake(frames: &mut impl Frames) -> Result<(), DiscordError> {
    frames.send_frame(json!({ "v": 1, "client_id": APPLICATION_ID }), OP_HANDSHAKE)?;
    let (opcode, reply) = frames.receive_frame()?;
    if opcode == u32::from(OP_FRAME) && reply["evt"] == "READY" {
        return Ok(());
    }
    Err(DiscordError::Connection(reason(&reply["message"])))
}

fn request_activity(frames: &mut impl Frames, activity: Value) -> Result<(), DiscordError> {
    static NEXT_NONCE: AtomicU64 = AtomicU64::new(1);
    let nonce = NEXT_NONCE.fetch_add(1, Ordering::Relaxed).to_string();
    frames.send_frame(
        json!({
            "cmd": "SET_ACTIVITY",
            "args": { "pid": std::process::id(), "activity": activity },
            "nonce": nonce,
        }),
        OP_FRAME,
    )?;

    loop {
        let (opcode, reply) = frames.receive_frame()?;
        if opcode == u32::from(OP_CLOSE) {
            return Err(DiscordError::Connection(reason(&reply["message"])));
        }
        if opcode == u32::from(OP_PING) {
            frames.send_frame(reply, OP_PONG)?;
            continue;
        }
        if reply["nonce"] != nonce.as_str() {
            continue;
        }
        if reply["evt"] == "ERROR" {
            return Err(DiscordError::Rejected(reason(&reply["data"]["message"])));
        }
        return Ok(());
    }
}

fn reason(message: &Value) -> String {
    message
        .as_str()
        .filter(|text| !text.is_empty())
        .unwrap_or("no reason given")
        .to_string()
}

fn to_payload(data: &DiscordActivity) -> activity::Activity<'_> {
    let mut payload = activity::Activity::new();
    if let Some(details) = &data.details {
        payload = payload.details(details);
    }
    if let Some(state) = &data.state {
        payload = payload.state(state);
    }

    if data.large_image_key.is_some() || data.small_image_key.is_some() {
        let mut assets = activity::Assets::new();
        if let Some(key) = &data.large_image_key {
            assets = assets.large_image(key);
            if let Some(text) = &data.large_image_text {
                assets = assets.large_text(text);
            }
        }
        if let Some(key) = &data.small_image_key {
            assets = assets.small_image(key);
            if let Some(text) = &data.small_image_text {
                assets = assets.small_text(text);
            }
        }
        payload = payload.assets(assets);
    }

    if let Some(start) = data.start_timestamp {
        payload = payload.timestamps(activity::Timestamps::new().start(start));
    }
    if let Some(size) = data.party_size {
        payload = payload.party(activity::Party::new().size(size));
    }
    if !data.buttons.is_empty() {
        let buttons = data
            .buttons
            .iter()
            .map(|button| activity::Button::new(&button.label, &button.url))
            .collect();
        payload = payload.buttons(buttons);
    }
    payload.status_display_type(match data.member_list_text {
        MemberListText::Name => activity::StatusDisplayType::Name,
        MemberListText::Details => activity::StatusDisplayType::Details,
        MemberListText::State => activity::StatusDisplayType::State,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    #[derive(Default)]
    struct FakeDiscord {
        sent: Vec<(u8, Value)>,
        replies: VecDeque<(u8, Value)>,
    }

    impl Frames for FakeDiscord {
        fn send_frame(&mut self, data: Value, opcode: u8) -> Result<(), DiscordError> {
            self.sent.push((opcode, data));
            Ok(())
        }

        fn receive_frame(&mut self) -> Result<(u32, Value), DiscordError> {
            let (opcode, mut reply) = self
                .replies
                .pop_front()
                .ok_or_else(|| DiscordError::Connection("pipe closed".to_string()))?;
            if reply["nonce"] == "current" {
                reply["nonce"] = self.sent[0].1["nonce"].clone();
            }
            Ok((u32::from(opcode), reply))
        }
    }

    #[test]
    fn reports_the_reply_to_its_own_request() {
        let mut discord = FakeDiscord {
            replies: VecDeque::from([
                (OP_PING, json!({ "beat": 1 })),
                (OP_FRAME, json!({ "nonce": "stale", "evt": "ERROR" })),
                (
                    OP_FRAME,
                    json!({
                        "nonce": "current",
                        "evt": "ERROR",
                        "data": { "message": "details is too short" },
                    }),
                ),
            ]),
            ..Default::default()
        };

        assert_eq!(
            request_activity(&mut discord, Value::Null),
            Err(DiscordError::Rejected("details is too short".to_string()))
        );
        assert_eq!(discord.sent[1], (OP_PONG, json!({ "beat": 1 })));
    }
}
