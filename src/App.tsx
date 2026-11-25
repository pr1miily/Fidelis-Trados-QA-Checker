import { useEffect } from 'react';
import { CircleAlert } from 'lucide-react';
import { APP_NAME } from './config/app';
import { useAppStore } from './state/appStore';
import { AppShell } from './layout/AppShell';
import { applyTheme } from './ui/themes';

function Splash() {
  return (
    <div className="splash">
      <img src={`${import.meta.env.BASE_URL}icon.png`} alt="" width={56} height={56} />
      <div className="splash-title">{APP_NAME}</div>
      <div className="splash-sub">Loading workspace…</div>
    </div>
  );
}

export function App() {
  const booted = useAppStore((s) => s.booted);
  const bootError = useAppStore((s) => s.bootError);
  const theme = useAppStore((s) => s.settings.theme);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    void useAppStore.getState().boot();
  }, []);

  if (!booted) return <Splash />;
  if (bootError) {
    return (
      <div className="splash">
        <CircleAlert size={32} className="tone-error-text" aria-hidden />
        <div className="splash-title">The workspace could not be loaded</div>
        <div className="splash-sub">{bootError}</div>
      </div>
    );
  }
  return <AppShell />;
}
