import { useEffect, useRef, useState } from 'react';
import { useWindowWidth } from '../hooks/useElementSize';
import { applyTheme } from '../ui/themes';
import { SidebarView, type SidebarModel } from './Sidebar';
import { openSidebarChannel, type PaneMessage, type ViewMessage } from './sidebarChannel';

const WAITING: SidebarModel = { view: null, openCount: null, configDirty: false, run: null };
/** Below this pane width only the icons are shown. */
const ICONS_ONLY_WIDTH = 170;

/**
 * The sidebar copy in the Trados navigation pane (index.html?pane=sidebar). It shows the state
 * the Fidelis view sends and passes clicks back; it reads no project data itself.
 */
export function SidebarPane() {
  const [state, setState] = useState<{ model: SidebarModel; theme: string } | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const width = useWindowWidth();

  useEffect(() => {
    const ch = openSidebarChannel();
    if (!ch) return;
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<ViewMessage | PaneMessage>) => {
      if (event.data.type === 'state') setState({ model: event.data.model, theme: event.data.theme });
    };
    ch.postMessage({ type: 'hello' } satisfies PaneMessage);
    return () => {
      ch.close();
      channel.current = null;
    };
  }, []);

  const theme = state?.theme;
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  const send = (message: PaneMessage) => channel.current?.postMessage(message);
  return (
    <div className="sidebar-pane">
      <SidebarView
        model={state?.model ?? WAITING}
        collapsed={width < ICONS_ONLY_WIDTH}
        onNavigate={(view) => send({ type: 'navigate', view })}
        onDismissRun={() => send({ type: 'dismissRun' })}
      />
    </div>
  );
}
