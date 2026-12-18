//! Updates through the signed Tauri updater. The editor decides whether to
//! offer an update (newer version, inside the rollout share); this installs
//! it. The update server and the public key are fixed at build time, so a
//! page can never point the app at another server:
//!   FW_UPDATE_URL      the Console address, like https://console.example.com
//!   FW_UPDATER_PUBKEY  the updater public key from `tauri signer generate`
//! Without them the build has no updates and says so.

use tauri::{AppHandle, Runtime};
use tauri_plugin_updater::UpdaterExt;

const UPDATE_URL: Option<&str> = option_env!("FW_UPDATE_URL");
const UPDATER_PUBKEY: Option<&str> = option_env!("FW_UPDATER_PUBKEY");
const CHANNELS: [&str; 3] = ["stable", "beta", "nightly"];

/// The Console's release feed for a channel, or None for an unknown channel.
pub fn feed_url(base: &str, channel: &str) -> Option<String> {
    let base = base.trim().trim_end_matches('/');
    if base.is_empty() || !CHANNELS.contains(&channel) {
        return None;
    }
    Some(format!("{base}/feed/{channel}.json"))
}

fn configured() -> Option<(&'static str, &'static str)> {
    let url = UPDATE_URL.filter(|s| !s.trim().is_empty())?;
    let key = UPDATER_PUBKEY.filter(|s| !s.trim().is_empty())?;
    Some((url, key))
}

/// Downloads, checks the signature of, and installs the newest release on
/// `channel`, then restarts. Returns Ok(None) when there is nothing newer.
#[tauri::command]
pub async fn install_update<R: Runtime>(
    app: AppHandle<R>,
    channel: String,
) -> Result<Option<String>, String> {
    let (base, key) = configured().ok_or("This build has no update server set.")?;
    let url = feed_url(base, &channel).ok_or("Unknown update channel.")?;
    let endpoint = url
        .parse()
        .map_err(|_| "The update address is not valid.".to_string())?;
    let updater = app
        .updater_builder()
        .pubkey(key)
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    // A file whose signature fails is refused here and nothing is installed.
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::feed_url;

    #[test]
    fn builds_the_channel_feed_address() {
        assert_eq!(
            feed_url("https://c.example.com/", "beta").as_deref(),
            Some("https://c.example.com/feed/beta.json")
        );
        assert_eq!(
            feed_url("https://c.example.com", "stable").as_deref(),
            Some("https://c.example.com/feed/stable.json")
        );
        assert_eq!(feed_url("https://c.example.com", "../x"), None);
        assert_eq!(feed_url("  ", "stable"), None);
    }
}
