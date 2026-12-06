import { InboxIcon } from 'lucide-react';

export default function EmptyState({ icon: Icon = InboxIcon, title = 'No data available', description, action }) {
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      padding: '32px 20px',
      gap: '8px',
      color: 'var(--text-secondary)',
      height: '100%',
    }}>
      <Icon size={28} style={{ color: 'var(--text-tertiary)', opacity: 0.7 }} />
      <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{title}</h3>
      {description && <p style={{ fontSize: '12px', color: 'var(--text-tertiary)', margin: 0 }}>{description}</p>}
      {action && <div style={{ marginTop: '8px' }}>{action}</div>}
    </div>
  );
}
