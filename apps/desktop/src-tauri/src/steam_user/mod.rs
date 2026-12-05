//! Identifies the Steam account the user is currently signed in with, without any
//! credentials: `loginusers.vdf` lists the remembered accounts, and the mtime of
//! `userdata/<account_id>/config/localconfig.vdf` tells which of them Steam is
//! actively writing for. Both paths exist verbatim on Windows, Linux and macOS, so
//! there is a single code path (no registry lookup).

use std::path::Path;

use keyvalues_parser::{Value, Vdf};
use serde::Serialize;
use ts_rs::TS;

const DEADLOCK_APP_ID: u32 = 1_422_450;
const INDIVIDUAL_STEAM_ID64_BASE: u64 = 76_561_197_960_265_728;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAccountDto {
  /// Steam3 account id - the id deadlock-api takes as `account_id`.
  pub account_id: u32,
  /// A SteamID64 exceeds `Number.MAX_SAFE_INTEGER`, so it crosses the bridge as text.
  pub steam_id64: String,
  pub account_name: String,
  pub persona_name: Option<String>,
  /// True for exactly one account: the best guess at "signed in right now".
  pub is_active: bool,
  /// Whether this account has local Deadlock user data.
  pub has_deadlock: bool,
  /// Unix seconds of the most recent sign of life, `None` when nothing is known.
  pub last_seen: Option<i64>,
}

/// What the filesystem knows about one account, split out so the ranking can be
/// unit-tested without a Steam installation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AccountActivity {
  /// mtime of `userdata/<account_id>/config/localconfig.vdf`, in unix seconds.
  pub local_config_mtime: Option<i64>,
  pub has_deadlock: bool,
}

/// A person in the signed-in account's local friends cache. Steam keeps names of
/// people it has seen there, so the list may hold more than confirmed friends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct SteamFriendDto {
  /// A SteamID64 exceeds `Number.MAX_SAFE_INTEGER`, so it crosses the bridge as text.
  pub steam_id64: String,
  pub name: String,
  /// The medium avatar on Steam's image CDN, from the hash Steam keeps beside the name.
  #[ts(optional)]
  #[serde(skip_serializing_if = "Option::is_none")]
  pub avatar_url: Option<String>,
}

/// Steam writes the avatar as a lowercase hex SHA-1; anything else stays out of the URL.
fn avatar_url(hash: &str) -> Option<String> {
  let is_sha1_hex =
    hash.len() == 40 && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
  is_sha1_hex.then(|| format!("https://avatars.steamstatic.com/{hash}_medium.jpg"))
}

pub fn account_id_of(steam_id64: u64) -> u32 {
  (steam_id64 & 0xFFFF_FFFF) as u32
}

pub fn steam_id64_of(account_id: u32) -> u64 {
  INDIVIDUAL_STEAM_ID64_BASE + u64::from(account_id)
}

fn child<'a>(value: &'a Value<'a>, key: &str) -> Option<&'a Value<'a>> {
  value.get_obj()?.get(key)?.first()
}

/// One entry of `loginusers.vdf`, with the fields Steam uses to mark which account
/// is the one currently signed in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RememberedAccount {
  pub steam_id64: u64,
  /// As written by Steam; lowercase it before using it as a ConnectCache key.
  pub account_name: String,
  pub persona_name: Option<String>,
  /// Older Steam builds write `MostRecent`, current ones only `AutoLogin`.
  pub most_recent: bool,
  pub auto_login: bool,
  /// Unix seconds of the last login, `0` when Steam wrote no `Timestamp`.
  pub timestamp: i64,
}

fn flag(user: &Value<'_>, key: &str) -> bool {
  child(user, key).and_then(Value::get_str) == Some("1")
}

pub fn remembered_accounts(steam_dir: &Path) -> Result<Vec<RememberedAccount>, String> {
  let path = steam_dir.join("config").join("loginusers.vdf");
  let text =
    std::fs::read_to_string(&path).map_err(|e| format!("cannot read loginusers.vdf: {e}"))?;
  let vdf = keyvalues_parser::parse(&text)
    .map(Vdf::from)
    .map_err(|e| format!("cannot parse loginusers.vdf: {e}"))?;
  let users = vdf.value.get_obj().ok_or("loginusers.vdf has no users")?;

  let mut accounts = Vec::new();
  for (key, entries) in users.iter() {
    let Ok(steam_id64) = key.parse::<u64>() else {
      log::warn!("skipping loginusers.vdf block with non-numeric key: {key}");
      continue;
    };
    let Some(user) = entries.first() else {
      continue;
    };
    let Some(name) = child(user, "AccountName").and_then(Value::get_str) else {
      log::warn!("skipping loginusers.vdf block {steam_id64} with no AccountName");
      continue;
    };
    accounts.push(RememberedAccount {
      steam_id64,
      account_name: name.to_owned(),
      persona_name: child(user, "PersonaName")
        .and_then(Value::get_str)
        .map(str::to_owned),
      most_recent: flag(user, "MostRecent"),
      auto_login: flag(user, "AutoLogin"),
      timestamp: child(user, "Timestamp")
        .and_then(Value::get_str)
        .and_then(|t| t.parse::<i64>().ok())
        .unwrap_or(0),
    });
  }
  Ok(accounts)
}

/// Sorts by "who did Steam touch last", then falls back to the flags Steam writes
/// into `loginusers.vdf`. The first entry is marked active.
pub fn rank_accounts(
  accounts: Vec<RememberedAccount>,
  activity: impl Fn(u32) -> AccountActivity,
) -> Vec<SteamAccountDto> {
  let mut ranked: Vec<(SteamAccountDto, RememberedAccount)> = accounts
    .into_iter()
    .map(|account| {
      let account_id = account_id_of(account.steam_id64);
      let probe = activity(account_id);
      // The session file is written while signed in, the vdf timestamp only at
      // login - whichever is newer is the better "last seen".
      let last_seen = probe
        .local_config_mtime
        .into_iter()
        .chain((account.timestamp > 0).then_some(account.timestamp))
        .max();
      (
        SteamAccountDto {
          account_id,
          steam_id64: account.steam_id64.to_string(),
          account_name: account.account_name.clone(),
          persona_name: account.persona_name.clone(),
          is_active: false,
          has_deadlock: probe.has_deadlock,
          last_seen,
        },
        account,
      )
    })
    .collect();

  ranked.sort_by(|(a_dto, a), (b_dto, b)| {
    b_dto
      .last_seen
      .cmp(&a_dto.last_seen)
      .then(b.most_recent.cmp(&a.most_recent))
      .then(b.auto_login.cmp(&a.auto_login))
      .then(b_dto.has_deadlock.cmp(&a_dto.has_deadlock))
      .then(a_dto.account_id.cmp(&b_dto.account_id))
  });

  let mut accounts: Vec<SteamAccountDto> = ranked.into_iter().map(|(dto, _)| dto).collect();
  if let Some(first) = accounts.first_mut() {
    first.is_active = true;
  }
  accounts
}

fn probe_activity(steam_dir: &Path, account_id: u32) -> AccountActivity {
  let user_dir = steam_dir.join("userdata").join(account_id.to_string());
  let local_config_mtime = std::fs::metadata(user_dir.join("config").join("localconfig.vdf"))
    .and_then(|meta| meta.modified())
    .ok()
    .and_then(|time| {
      time
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs() as i64)
    });

  AccountActivity {
    local_config_mtime,
    has_deadlock: user_dir.join(DEADLOCK_APP_ID.to_string()).is_dir(),
  }
}

/// Every remembered Steam account, most recently used first. Empty when Steam or
/// `loginusers.vdf` cannot be read - the UI then asks for an account id instead of
/// showing an error.
pub fn list_accounts() -> Vec<SteamAccountDto> {
  let steam = match steamlocate::SteamDir::locate() {
    Ok(steam) => steam,
    Err(e) => {
      log::warn!("cannot locate Steam for account detection: {e}");
      return Vec::new();
    }
  };
  let steam_dir = steam.path().to_path_buf();
  list_accounts_in(&steam_dir)
}

pub fn list_accounts_in(steam_dir: &Path) -> Vec<SteamAccountDto> {
  match remembered_accounts(steam_dir) {
    Ok(accounts) => rank_accounts(accounts, |account_id| probe_activity(steam_dir, account_id)),
    Err(e) => {
      log::warn!("cannot read remembered Steam accounts: {e}");
      Vec::new()
    }
  }
}

/// `localconfig.vdf` keys people by account id under `UserLocalConfigStore > friends`.
/// Groups sit beside them under 64-bit ids, and the user's own entry may have no name.
pub fn friends_in_local_config(
  text: &str,
  own_account_id: u32,
) -> Result<Vec<SteamFriendDto>, String> {
  // The parse error quotes the file, which holds other people's names.
  let vdf = keyvalues_parser::parse(text)
    .map(Vdf::from)
    .map_err(|_| "cannot parse localconfig.vdf".to_owned())?;
  let friends = child(&vdf.value, "friends")
    .and_then(Value::get_obj)
    .ok_or("localconfig.vdf has no friends block")?;

  let mut found: Vec<SteamFriendDto> = friends
    .iter()
    .filter_map(|(key, entries)| {
      let account_id = key.parse::<u32>().ok()?;
      if account_id == own_account_id {
        return None;
      }
      let entry = entries.first()?;
      let name = child(entry, "name")?.get_str()?.trim();
      (!name.is_empty()).then(|| SteamFriendDto {
        steam_id64: steam_id64_of(account_id).to_string(),
        name: name.to_owned(),
        avatar_url: child(entry, "avatar")
          .and_then(Value::get_str)
          .and_then(avatar_url),
      })
    })
    .collect();
  found.sort_by_cached_key(|friend| friend.name.to_lowercase());
  Ok(found)
}

/// The friends cached for one local account; empty when Steam or the file cannot be read.
pub fn list_friends(steam_id64: u64) -> Vec<SteamFriendDto> {
  match steamlocate::SteamDir::locate() {
    Ok(steam) => list_friends_in(steam.path(), steam_id64),
    Err(e) => {
      log::warn!("cannot locate Steam for the friends list: {e}");
      Vec::new()
    }
  }
}

pub fn list_friends_in(steam_dir: &Path, steam_id64: u64) -> Vec<SteamFriendDto> {
  let account_id = account_id_of(steam_id64);
  let path = steam_dir
    .join("userdata")
    .join(account_id.to_string())
    .join("config")
    .join("localconfig.vdf");
  let friends = std::fs::read(&path)
    .map_err(|e| format!("cannot read localconfig.vdf: {e}"))
    .and_then(|bytes| friends_in_local_config(&String::from_utf8_lossy(&bytes), account_id));
  friends.unwrap_or_else(|e| {
    log::warn!("cannot read the Steam friends list: {e}");
    Vec::new()
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  fn account(steam_id64: u64, name: &str) -> RememberedAccount {
    RememberedAccount {
      steam_id64,
      account_name: name.to_owned(),
      persona_name: Some(name.to_uppercase()),
      most_recent: false,
      auto_login: false,
      timestamp: 0,
    }
  }

  const ALICE: u64 = 76561198371579856;
  const BOB: u64 = 76561198000000000;

  #[test]
  fn picks_the_account_with_the_freshest_session_file() {
    let ranked = rank_accounts(
      vec![
        RememberedAccount {
          timestamp: 2_000,
          auto_login: true,
          ..account(BOB, "bob")
        },
        RememberedAccount {
          timestamp: 1_000,
          ..account(ALICE, "alice")
        },
      ],
      |account_id| AccountActivity {
        // Alice is signed in right now, even though Bob holds the AutoLogin flag.
        local_config_mtime: (account_id == account_id_of(ALICE)).then_some(9_000),
        has_deadlock: true,
      },
    );

    assert_eq!(ranked[0].account_name, "alice");
    assert!(ranked[0].is_active);
    assert_eq!(ranked[0].last_seen, Some(9_000));
    assert!(!ranked[1].is_active);
    // Bob has no session file, so his login timestamp stands in for it.
    assert_eq!(ranked[1].last_seen, Some(2_000));
  }

  #[test]
  fn falls_back_to_flags_when_no_session_file_exists() {
    let ranked = rank_accounts(
      vec![
        account(BOB, "bob"),
        RememberedAccount {
          most_recent: true,
          ..account(ALICE, "alice")
        },
      ],
      |_| AccountActivity::default(),
    );

    assert_eq!(ranked[0].account_name, "alice");
    assert!(ranked[0].is_active);
  }

  #[test]
  fn exposes_the_steam3_account_id_and_a_string_steam_id64() {
    let ranked = rank_accounts(vec![account(ALICE, "alice")], |_| {
      AccountActivity::default()
    });

    assert_eq!(ranked[0].account_id, 411_314_128);
    assert_eq!(ranked[0].steam_id64, "76561198371579856");
    assert_eq!(ranked[0].last_seen, None);
  }

  #[test]
  fn marks_exactly_one_account_active() {
    let ranked = rank_accounts(vec![account(ALICE, "alice"), account(BOB, "bob")], |_| {
      AccountActivity::default()
    });

    assert_eq!(ranked.iter().filter(|a| a.is_active).count(), 1);
  }

  #[test]
  fn handles_an_empty_installation() {
    assert!(rank_accounts(Vec::new(), |_| AccountActivity::default()).is_empty());
  }

  const OWN_ACCOUNT: u32 = 411_314_128;
  const LOCAL_CONFIG: &str = r#"
"UserLocalConfigStore"
{
  "friends"
  {
    "411314128"
    {
      "NameHistory" { "0" "Me" }
    }
    "39735272"
    {
      "name" "zed"
      "avatar" "0123456789abcdef0123456789abcdef01234567"
      "NameHistory" { "0" "zed" }
    }
    "100000001"
    {
      "name" "Amber"
    }
    "100000005"
    {
      "name" "Bram"
      "avatar" "0123456789ABCDEF0123456789ABCDEF01234567"
    }
    "100000006"
    {
      "name" "Cleo"
      "avatar" "0123456789abcdef0123456789abcdef/../x.jp"
    }
    "100000002"
    {
      "avatar" "abc"
    }
    "100000003"
    {
      "name" "  "
    }
    "103582791429521412"
    {
      "name" "Some Group"
      "tag" "GRP"
    }
    "100000004" "1"
    "PersonaName" "Me"
    "communitypreferences" "abc"
  }
}
"#;

  #[test]
  fn lists_named_people_from_the_friends_block() {
    let friends = friends_in_local_config(LOCAL_CONFIG, OWN_ACCOUNT).unwrap();

    assert_eq!(
      friends,
      vec![
        SteamFriendDto {
          steam_id64: "76561198060265729".to_owned(),
          name: "Amber".to_owned(),
          avatar_url: None,
        },
        SteamFriendDto {
          steam_id64: "76561198060265733".to_owned(),
          name: "Bram".to_owned(),
          avatar_url: None,
        },
        SteamFriendDto {
          steam_id64: "76561198060265734".to_owned(),
          name: "Cleo".to_owned(),
          avatar_url: None,
        },
        SteamFriendDto {
          steam_id64: "76561198000001000".to_owned(),
          name: "zed".to_owned(),
          avatar_url: Some(
            "https://avatars.steamstatic.com/0123456789abcdef0123456789abcdef01234567_medium.jpg"
              .to_owned()
          ),
        },
      ]
    );
  }

  #[test]
  fn skips_the_users_own_entry_even_when_it_has_a_name() {
    let friends = friends_in_local_config(LOCAL_CONFIG, 100_000_001).unwrap();

    assert!(friends.iter().all(|friend| friend.name != "Amber"));
  }

  #[test]
  fn converts_between_account_ids_and_steam_id64s() {
    assert_eq!(steam_id64_of(account_id_of(ALICE)), ALICE);
    assert_eq!(steam_id64_of(OWN_ACCOUNT), ALICE);
  }

  #[test]
  fn has_no_friends_without_a_readable_local_config() {
    let empty = tempfile::tempdir().unwrap();

    assert!(list_friends_in(empty.path(), ALICE).is_empty());
    assert!(friends_in_local_config("\"UserLocalConfigStore\" {}", OWN_ACCOUNT).is_err());
  }

  #[test]
  fn reads_the_local_config_of_the_given_account() {
    let steam = tempfile::tempdir().unwrap();
    let config = steam
      .path()
      .join("userdata")
      .join(OWN_ACCOUNT.to_string())
      .join("config");
    std::fs::create_dir_all(&config).unwrap();
    std::fs::write(config.join("localconfig.vdf"), LOCAL_CONFIG).unwrap();

    assert_eq!(list_friends_in(steam.path(), ALICE).len(), 4);
  }
}
