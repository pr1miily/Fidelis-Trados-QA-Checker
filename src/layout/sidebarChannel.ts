import type { ViewId } from '../state/appStore';
import type { SidebarModel } from './Sidebar';

/**
 * The Fidelis view and the sidebar copy in the Trados navigation pane are two pages of the
 * same origin in one WebView2 profile (two tabs, in a browser), so they talk over a
 * BroadcastChannel. The view sends its state; the pane sends clicks.
 */
export const SIDEBAR_CHANNEL = 'martell-sidebar';

export type PaneMessage = { type: 'hello' } | { type: 'navigate'; view: ViewId } | { type: 'dismissRun' };
export type ViewMessage = { type: 'state'; model: SidebarModel; theme: string };

export function openSidebarChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SIDEBAR_CHANNEL);
}
