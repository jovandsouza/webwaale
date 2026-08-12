/**
 * Privacy-conscious analytics, configurable via environment variables.
 *
 * By default tracking is a complete no-op: no network calls, no cookies, no
 * third-party scripts. When VITE_ANALYTICS_DEBUG=true (or a real provider
 * event endpoint is wired in later) events are reported.
 *
 * Events tracked: page_view, whatsapp_click, phone_click, contact_started,
 * contact_submitted, cta_click.
 */

type EventName =
  | 'page_view'
  | 'whatsapp_click'
  | 'phone_click'
  | 'contact_started'
  | 'contact_submitted'
  | 'cta_click';

const DEBUG = import.meta.env.VITE_ANALYTICS_DEBUG === 'true';

/** Reports a business event. No-op unless analytics is enabled. */
export function trackEvent(name: EventName, data: Record<string, string | number | boolean> = {}): void {
  if (!DEBUG) return;
  // A real provider (e.g. Plausible, GoatCounter, Umami — all cookieless and
  // privacy-respecting) would be called here later via an env-configured URL.
  // eslint-disable-next-line no-console
  console.debug('[analytics]', name, data);
}
