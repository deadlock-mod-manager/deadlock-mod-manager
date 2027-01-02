import { ArrowUpIcon } from "@deadlock-mods/ui/icons";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { DISCORD_URL, DOCS_URL, GITHUB_REPO } from "@/lib/constants";
import { seo } from "@/utils/seo";

export const Route = createFileRoute("/privacy")({
  component: PrivacyComponent,
  head: () =>
    seo({
      title: "Privacy Policy | Deadlock Mod Manager",
      description:
        "What data Deadlock Mod Manager and deadlockmods.app collect, how it is stored, how Discord bot features, analytics and crash reports work, and how to contact us about privacy.",
      path: "/privacy",
    }),
});

function PrivacyComponent() {
  const { t } = useTranslation("common", { lng: "en" });
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 400);
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className='min-h-screen bg-background'>
      <div className='container mx-auto max-w-6xl py-12'>
        {/* Header */}
        <div className='mb-12 text-center'>
          <h1 className='mb-4 font-bold font-primary text-5xl tracking-tight'>
            Privacy Policy
          </h1>
          <p className='text-muted-foreground text-xl'>
            Learn how we handle your data and protect your privacy
          </p>
          <div className='mx-auto mt-6 h-1 w-24 bg-primary'></div>
          <p className='text-muted-foreground text-sm mt-4'>
            {t("privacy.updated")}
          </p>
        </div>

        <p className='text-muted-foreground leading-relaxed mb-8'>
          {t("privacy.scope")}
        </p>

        <div className='grid gap-8 lg:grid-cols-4'>
          <aside className='lg:col-span-1'>
            <div className='sticky top-8 rounded-lg border bg-card p-6'>
              <h2 className='mb-4 font-semibold text-lg'>Table of Contents</h2>
              <nav className='space-y-2'>
                {[
                  {
                    id: "information-collection",
                    title: "1. Information Collection",
                  },
                  {
                    id: "data-storage",
                    title: "2. Data Storage & API Communication",
                  },
                  {
                    id: "third-party-content",
                    title: "3. Third-Party Content",
                  },
                  { id: "system-access", title: "4. System Access" },
                  {
                    id: "analytics-crash-reports",
                    title: "5. Analytics & Crash Reports",
                  },
                  { id: "discord-bot", title: t("privacy.sections.discord") },
                  { id: "updates", title: t("privacy.sections.updates") },
                  {
                    id: "changes-policy",
                    title: t("privacy.sections.changes"),
                  },
                  { id: "contact", title: t("privacy.sections.contact") },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => scrollToSection(item.id)}
                    className='block w-full text-left text-muted-foreground text-sm transition-colors hover:text-primary'>
                    {item.title}
                  </button>
                ))}
              </nav>
            </div>
          </aside>

          <main className='lg:col-span-3'>
            <div className='space-y-8'>
              <section className='scroll-mt-8'>
                <h2
                  id='information-collection'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  1. Information Collection
                </h2>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.desktopCollection")}
                </p>

                <h3 className='text-xl font-semibold mb-4'>Usage Data</h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  We collect different types of usage data depending on your
                  consent preferences:
                </p>

                <div className='mb-6'>
                  <h4 className='text-lg font-medium mb-3 text-foreground'>
                    Data Collected Regardless of Consent
                  </h4>
                  <p className='text-muted-foreground text-sm mb-3'>
                    The following technical data is necessary for basic service
                    operation:
                  </p>
                  <ul className='space-y-2 text-muted-foreground ml-6 mb-4'>
                    <li className='list-disc'>
                      IP address, used for rate limiting and stored with each
                      sign-in session
                    </li>
                    <li className='list-disc'>
                      API request patterns and response times
                    </li>
                    <li className='list-disc'>
                      Basic error logs for service stability
                    </li>
                    <li className='list-disc'>
                      Geographic region (country-level only)
                    </li>
                  </ul>
                </div>

                <div className='mb-6'>
                  <h4 className='text-lg font-medium mb-3 text-foreground'>
                    Analytics Data (Off Until You Agree)
                  </h4>
                  <div className='rounded-lg border-l-4 border-orange-500 bg-orange-500/10 p-4 mb-4'>
                    <p className='text-sm text-muted-foreground'>
                      The desktop app collects the following only after you turn
                      on usage analytics, either when it asks or in Privacy
                      Settings. You can turn it off again at any time.
                    </p>
                  </div>
                  <ul className='space-y-2 text-muted-foreground ml-6'>
                    <li className='list-disc'>
                      Browser type and version (for web interface)
                    </li>
                    <li className='list-disc'>
                      Pages visited within the application
                    </li>
                    <li className='list-disc'>Time and date of visits</li>
                    <li className='list-disc'>
                      A hardware ID for your PC, provided by your operating
                      system
                    </li>
                    <li className='list-disc'>
                      Operating system and app version
                    </li>
                    <li className='list-disc'>
                      User interaction patterns and feature usage
                    </li>
                    <li className='list-disc'>
                      Session duration and navigation flows
                    </li>
                    <li className='list-disc'>
                      Mod management activities (downloads, installations)
                    </li>
                  </ul>
                </div>

                <h3 className='text-xl font-semibold mb-4'>
                  How We Use Collected Data
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  We use collected data for purposes including:
                </p>
                <ul className='space-y-2 text-muted-foreground ml-6'>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Providing and maintaining the Service:
                    </strong>{" "}
                    Ensuring the application functions correctly and remains
                    accessible
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Notifying you about Service changes:
                    </strong>{" "}
                    Communicating important updates, new features, or
                    maintenance schedules
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Allowing participation in interactive features:
                    </strong>{" "}
                    Enabling mod sharing, profile management, and community
                    features
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Providing customer support:
                    </strong>{" "}
                    Troubleshooting issues and assisting with technical problems
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Analyzing and improving our Service:
                    </strong>{" "}
                    Understanding usage patterns to enhance performance and user
                    experience
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Moderating mod submissions:
                    </strong>{" "}
                    Ensuring quality and safety of community-contributed content
                  </li>
                </ul>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='data-storage'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  2. Data Storage and API Communication
                </h2>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  The majority of your data, including mod files and settings,
                  is stored locally on your computer. However, the application
                  does communicate with our API servers for certain
                  functionality:
                </p>
                <ul className='space-y-2 text-muted-foreground ml-6 mb-4'>
                  <li className='list-disc'>
                    <strong className='text-foreground'>Mod Discovery:</strong>{" "}
                    Catalog, detail, and update requests go directly from the
                    app to the GameBanana API. Searching and filtering mods use
                    a copy of the catalog stored on your computer, so they are
                    not sent to us or to GameBanana. These requests do not
                    include a Deadlock Mod Manager user identifier
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>Mod Downloads:</strong>{" "}
                    Mod archives are downloaded directly from GameBanana or its
                    selected file server. GameBanana receives the network
                    information normally included in an HTTPS request, such as
                    your IP address and user agent
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Profile Sharing:
                    </strong>{" "}
                    When you share a mod profile, its name, mod list, app
                    version, and your hardware ID are stored on our servers
                  </li>
                </ul>
                <div className='rounded-lg border-l-4 border-blue-500 bg-blue-500/10 p-4 mb-4'>
                  <p className='font-medium text-blue-500 mb-2'>
                    Traffic Analytics
                  </p>
                  <p className='text-sm text-muted-foreground'>
                    We use Cloudflare Analytics to monitor API traffic,
                    performance, and security. This includes anonymous request
                    metrics, geographic regions, and basic traffic patterns. No
                    personal data is collected through these analytics.
                  </p>
                </div>
                <p className='text-muted-foreground leading-relaxed'>
                  {t("privacy.serverStorage")}
                </p>
                <p className='text-muted-foreground leading-relaxed mt-4'>
                  For every service the desktop app contacts, what each one
                  receives, and the setting that controls it, see{" "}
                  <a
                    href={`${DOCS_URL}/using-mod-manager/privacy`}
                    rel='noopener noreferrer'
                    target='_blank'
                    className='text-primary hover:underline'>
                    Privacy and Network Activity
                  </a>{" "}
                  in our documentation.
                </p>

                <h3 className='text-xl font-semibold mt-6 mb-4'>Friends</h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  Your friends in the desktop app see the name you show to
                  friends, your avatar, whether you are online or in game, what
                  you are doing in the game, such as the hero you are playing,
                  and your Steam ID if you linked Steam.
                </p>
                <ul className='space-y-2 text-muted-foreground ml-6'>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Discord username:
                    </strong>{" "}
                    So friends can add you by your Discord username, we store
                    the username, display name and avatar of the Discord account
                    you linked
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>Your mods:</strong> Only
                    if you turn on "Let friends see my mods", we store the IDs
                    of the GameBanana mods that are on in your active profile,
                    and of your own skins while a friend's skin replaces them,
                    and show them to your friends. Turning it off deletes the
                    list
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>Name search:</strong>{" "}
                    Only people who turn on "Let people find me by name" appear
                    when someone searches by name. Results show their name and
                    avatar, never their Steam or Discord IDs. An avatar that
                    would reveal a Discord ID is left out
                  </li>
                  <li className='list-disc'>
                    <strong className='text-foreground'>
                      Adding by Steam or Discord:
                    </strong>{" "}
                    When you add someone by Steam profile, Discord ID or Discord
                    username, the app answers the same way whether or not they
                    use Deadlock Mod Manager
                  </li>
                </ul>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='third-party-content'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  3. Third-Party Content
                </h2>
                <p className='text-muted-foreground leading-relaxed'>
                  When you download mods through the application, you are
                  accessing content from third-party sources. We recommend
                  reviewing the privacy policies of these sources.
                </p>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='system-access'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  4. System Access
                </h2>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  The application requires access to:
                </p>
                <ul className='space-y-2 text-muted-foreground ml-6'>
                  <li className='list-disc'>
                    Your game installation directory to install mods
                  </li>
                  <li className='list-disc'>
                    Internet access to download mod files
                  </li>
                  <li className='list-disc'>
                    Local storage to save settings and cached files
                  </li>
                </ul>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='analytics-crash-reports'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-6'>
                  5. Analytics and Crash Reports
                </h2>

                <div className='space-y-6'>
                  <div>
                    <h3 className='text-xl font-semibold mb-4'>
                      Usage Analytics (Off Until You Agree)
                    </h3>

                    <div className='rounded-lg border-l-4 border-primary bg-primary/10 p-4 mb-4'>
                      <p className='font-medium text-primary mb-2'>
                        Privacy Control
                      </p>
                      <p className='text-sm text-muted-foreground'>
                        Analytics are off until you agree, and can be turned off
                        again at any time in Privacy Settings.
                      </p>
                    </div>

                    <p className='text-muted-foreground leading-relaxed mb-4'>
                      With your consent, we collect usage analytics through
                      Google Analytics 4 to improve the application. When
                      enabled, we collect:
                    </p>

                    <ul className='space-y-2 text-muted-foreground ml-6 mb-4'>
                      <li className='list-disc'>
                        App usage patterns (pages visited, features used)
                      </li>
                      <li className='list-disc'>
                        Mod management activities (downloads, installations,
                        uninstalls)
                      </li>
                      <li className='list-disc'>
                        Error occurrences and performance metrics
                      </li>
                      <li className='list-disc'>
                        Session duration and navigation flows
                      </li>
                      <li className='list-disc'>
                        General settings preferences
                      </li>
                    </ul>

                    <p className='text-muted-foreground leading-relaxed'>
                      <strong className='text-foreground'>Identifier:</strong>{" "}
                      Each event carries your PC's hardware ID. We do not send
                      your name, email, or Steam account. The same hardware ID
                      is sent when you share a profile or report a mod. All
                      analytics data is processed in accordance with{" "}
                      <a
                        href='https://policies.google.com/privacy'
                        rel='noopener noreferrer'
                        target='_blank'
                        className='text-primary hover:underline'>
                        Google's Privacy Policy
                      </a>
                      .
                    </p>
                  </div>

                  <div>
                    <h3 className='text-xl font-semibold mb-4'>
                      Crash Reports
                    </h3>
                    <p className='text-muted-foreground leading-relaxed mb-4'>
                      The desktop app does not send crash reports. Its logs and
                      Deadlock crash dumps are analysed on your computer and
                      stay there.
                    </p>
                    <p className='text-muted-foreground leading-relaxed'>
                      Our servers use Sentry.io to record their own errors, such
                      as error details and stack traces. This does not include
                      data from your computer. It is processed in accordance
                      with{" "}
                      <a
                        href='https://sentry.io/privacy/'
                        rel='noopener noreferrer'
                        target='_blank'
                        className='text-primary hover:underline'>
                        Sentry's Privacy Policy
                      </a>
                      .
                    </p>
                  </div>
                </div>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='discord-bot'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  {t("privacy.sections.discord")}
                </h2>
                <h3 className='text-xl font-semibold mb-4'>
                  {t("privacy.discord.dataTitle")}
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.data")}
                </p>
                <h3 className='text-xl font-semibold mb-4'>
                  {t("privacy.discord.languageTitle")}
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.language")}
                </p>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.languageData")}
                </p>
                <h3 className='text-xl font-semibold mb-4'>
                  {t("privacy.discord.sharingTitle")}
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.sharing")}
                </p>
                <h3 className='text-xl font-semibold mb-4'>
                  {t("privacy.discord.retentionTitle")}
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.retention")}
                </p>
                <h3 className='text-xl font-semibold mb-4'>
                  {t("privacy.discord.controlsTitle")}
                </h3>
                <p className='text-muted-foreground leading-relaxed mb-4'>
                  {t("privacy.discord.controls")}
                </p>
                <p className='text-muted-foreground leading-relaxed'>
                  <Trans
                    t={t}
                    i18nKey='privacy.discord.contact'
                    components={{
                      discord: (
                        <a
                          href={DISCORD_URL}
                          rel='noopener noreferrer'
                          target='_blank'
                          className='text-primary hover:underline'
                        />
                      ),
                    }}
                  />
                </p>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='updates'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  {t("privacy.sections.updates")}
                </h2>
                <p className='text-muted-foreground leading-relaxed'>
                  The application may check for updates when connected to the
                  internet. This process only downloads version information and
                  does not transmit any personal data.
                </p>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='changes-policy'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  {t("privacy.sections.changes")}
                </h2>
                <p className='text-muted-foreground leading-relaxed'>
                  We may update this privacy policy from time to time. Any
                  changes will be reflected in the application and on our
                  website.
                </p>
              </section>

              <section className='scroll-mt-8'>
                <h2
                  id='contact'
                  className='text-2xl font-semibold border-b border-border pb-2 mb-4'>
                  {t("privacy.sections.contact")}
                </h2>
                <p className='text-muted-foreground leading-relaxed'>
                  For questions about this Privacy Policy, please create an
                  issue on our{" "}
                  <a
                    href={GITHUB_REPO}
                    rel='noopener noreferrer'
                    target='_blank'
                    className='text-primary hover:underline'>
                    GitHub repository
                  </a>
                  .
                </p>
              </section>
            </div>
          </main>
        </div>

        {/* Back to Top Button */}
        {showBackToTop && (
          <button
            onClick={scrollToTop}
            className='fixed right-8 bottom-8 z-50 rounded-full bg-primary p-3 text-primary-foreground shadow-lg transition-all hover:scale-110 hover:bg-primary/90'
            aria-label='Back to top'>
            <ArrowUpIcon className='h-5 w-5' />
          </button>
        )}
      </div>
    </div>
  );
}
