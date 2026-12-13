use crate::reminders::Delivery;
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::Uri,
    System::Launcher,
    UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
    },
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
    core::HSTRING,
};

struct Apartment;

impl Apartment {
    fn new() -> windows::core::Result<Self> {
        // The scheduler owns a dedicated thread, and every successful initialization is balanced.
        unsafe {
            RoInitialize(RO_INIT_MULTITHREADED)?;
        }
        Ok(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            RoUninitialize();
        }
    }
}

pub struct WindowsToasts {
    notifier: ToastNotifier,
    scheme: String,
    _apartment: Apartment,
}

fn xml_text(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn toast_content(
    scheme: &str,
    delivery: &Delivery,
    sound: crate::reminders::Sound,
    minutes: u32,
) -> String {
    let body = if delivery.description.is_empty() {
        "A little reminder for your day."
    } else {
        &delivery.description
    };
    let link = format!("{scheme}://occurrence/{}/{}", delivery.id, delivery.attempt);
    format!(
        concat!(
            "<toast activationType=\"protocol\" launch=\"{scheme}://open\">",
            "<visual><binding template=\"ToastGeneric\"><text>{title}</text><text>{body}</text></binding></visual>{audio}",
            "<actions><action activationType=\"protocol\" content=\"Snooze {minutes} min\" arguments=\"{link}/snooze\"/>",
            "<action activationType=\"protocol\" content=\"Dismiss\" arguments=\"{link}/dismiss\"/>",
            "<action activationType=\"protocol\" content=\"Complete\" arguments=\"{link}/complete\"/></actions></toast>"
        ),
        scheme = scheme,
        link = link,
        title = xml_text(&delivery.title),
        body = xml_text(body),
        minutes = minutes,
        audio = match sound {
            crate::reminders::Sound::System => "",
            crate::reminders::Sound::Chime => "<audio src=\"ms-winsoundevent:Notification.IM\"/>",
            crate::reminders::Sound::Silent => "<audio silent=\"true\"/>",
        }
    )
}

impl WindowsToasts {
    pub fn new(identifier: &str) -> windows::core::Result<Self> {
        let apartment = Apartment::new()?;
        let notifier =
            ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(identifier))?;
        Ok(Self {
            notifier,
            scheme: super::scheme(identifier),
            _apartment: apartment,
        })
    }

    pub fn permission(&self) -> &'static str {
        match self.notifier.Setting() {
            Ok(NotificationSetting::Enabled) => "enabled",
            Ok(NotificationSetting::DisabledForApplication) => "app-disabled",
            Ok(NotificationSetting::DisabledForUser) => "user-disabled",
            Ok(NotificationSetting::DisabledByGroupPolicy) => "policy-disabled",
            Ok(NotificationSetting::DisabledByManifest) => "unavailable",
            _ => "unknown",
        }
    }

    pub fn send(
        &self,
        delivery: &Delivery,
        sound: crate::reminders::Sound,
        minutes: u32,
    ) -> windows::core::Result<()> {
        // Windows can report no setting before the application's first toast. Show still applies OS policy.
        if self
            .notifier
            .Setting()
            .is_ok_and(|setting| setting != NotificationSetting::Enabled)
        {
            return Err(windows::core::Error::from_hresult(windows::core::HRESULT(
                0x80070005u32 as i32,
            )));
        }
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(toast_content(
            &self.scheme,
            delivery,
            sound,
            minutes,
        )))?;
        let toast = ToastNotification::CreateToastNotification(&document)?;
        toast.SetTag(&HSTRING::from(&delivery.id[..16]))?;
        toast.SetGroup(&HSTRING::from("ta-da-reminders"))?;
        self.notifier.Show(&toast)
    }
}

pub fn open_settings() -> windows::core::Result<()> {
    let uri = Uri::CreateUri(&HSTRING::from("ms-settings:notifications"))?;
    let _ = Launcher::LaunchUriAsync(&uri)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escapes_user_text_before_it_reaches_windows() {
        let xml = toast_content(
            "app-tada-reminder",
            &Delivery {
                title: "A & B".into(),
                description: "<action>read</action>".into(),
                id: "00000000-0000-4000-8000-000000000000".into(),
                attempt: 1,
            },
            crate::reminders::Sound::Silent,
            15,
        );
        assert!(xml.contains("A &amp; B"));
        assert!(xml.contains("&lt;action&gt;read&lt;/action&gt;"));
        assert_eq!(xml.matches("<action ").count(), 3);
        assert!(xml.contains("/1/complete"));
        assert!(xml.contains("<audio silent=\"true\"/>"));
        assert!(xml.contains("Snooze 15 min"));
    }
}
