//! Sign-in to user-chosen sync servers over Steam OpenID and token-bearing
//! requests to them. The login secret never leaves Rust, and no command hands
//! a token to the webview: it only names a server origin and a `/v1/` route.
//! The tokens are stored in the app's state store, which the webview can load
//! through `store:default` like any file that permission resolves.

pub mod links;
pub mod login;
pub mod origin;
pub mod tokens;
