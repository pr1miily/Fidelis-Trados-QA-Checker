import { useAppStore } from '../state/appStore';
import { SHORTCUT_GROUPS } from '../ui/navigation';
import { Kbd } from '../components/Kbd';
import { Modal } from '../components/Modal';

export function ShortcutsDialog() {
  const open = useAppStore((s) => s.dialog === 'shortcuts');
  const close = useAppStore((s) => s.closeDialog);
  return (
    <Modal open={open} onClose={close} title="Keyboard shortcuts" description="Everything important is reachable without the mouse." width={640}>
      <div className="shortcut-groups">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="shortcut-group">
            <h3>{group.title}</h3>
            <dl>
              {group.items.map(([keys, label]) => (
                <div key={keys} className="shortcut-row">
                  <dt>
                    {keys.split(' / ').map((k, i) => (
                      <span key={k}>
                        {i > 0 && <span className="muted"> / </span>}
                        <Kbd>{k}</Kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
