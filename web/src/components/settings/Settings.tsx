/** Settings shell (AD-6): left nav + content, one URL per page (/settings/<tab>). */
import { Fragment, useEffect, useRef, type ComponentType } from 'react';
import GeneralSettings from './GeneralSettings.tsx';
import AppearanceSettings from './AppearanceSettings.tsx';
import ImapBackupSettings from './ImapBackupSettings.tsx';
import MailboxSettings from './MailboxSettings.tsx';
import LabelSettings from './LabelSettings.tsx';
import NotificationSettings from './NotificationSettings.tsx';
import SecuritySettings from './SecuritySettings.tsx';
import EncryptionSettings from './EncryptionSettings.tsx';
import FilterSettings from './FilterSettings.tsx';
import AiSettings from './AiSettings.tsx';
import UserSettings from './UserSettings.tsx';
import RulesSettings from './RulesSettings.tsx';
import AutomationSettings from './AutomationSettings.tsx';
import LogsSettings from './LogsSettings.tsx';
import AuditSettings from './AuditSettings.tsx';
import HealthSettings from './HealthSettings.tsx';
import StorageSettings from './StorageSettings.tsx';
import DevicesSettings from './DevicesSettings.tsx';
import BackupSettings from './BackupSettings.tsx';
import ArchivesSettings from './ArchivesSettings.tsx';
import SendingSettings from './SendingSettings.tsx';
import BusinessSettings from './BusinessSettings.tsx';
import ContactsSettings from './ContactsSettings.tsx';
import IntegrationsSettings from './IntegrationsSettings.tsx';
import AlertsSettings from './AlertsSettings.tsx';
import TemplatesView from '../TemplatesView.tsx';
import { useSession } from '../../state/session.ts';
import { useMail, scopeToSlug } from '../../state/mail.ts';
import { navigate, useRouter } from '../../router.ts';
import {
  SettingsIcon, MailboxIcon, TagIcon, FilterIcon, SparkleIcon, UsersIcon, LogoutIcon, BackIcon, RulesIcon, ImportIcon,
  LogsIcon, DevicesIcon, ContactsIcon, SentIcon, BackupIcon, PaletteIcon, TemplateIcon, BellIcon, LockIcon, HelpIcon, KeyboardIcon, HealthIcon, CloudIcon, KeyIcon, AuditIcon, ReadLaterIcon,
} from '../../icons.tsx';
import LeadSettings from './LeadSettings.tsx';
import NewsletterSettings from './NewsletterSettings.tsx';
import SettingsSearch from './SettingsSearch.tsx';
import { useUi } from '../../state/ui.ts';

type Tab = { id: string; name: string; group: string; Icon: ComponentType<{ className?: string }>; C: ComponentType; admin?: boolean };
/** Order here = order in the menu; `group` makes the section headings. */
const TABS: Tab[] = [
  { id: 'general', name: 'General', group: 'General', Icon: SettingsIcon, C: GeneralSettings },
  { id: 'appearance', name: 'Appearance', group: 'General', Icon: PaletteIcon, C: AppearanceSettings },
  { id: 'mailboxes', name: 'Accounts', group: 'Accounts', Icon: MailboxIcon, C: MailboxSettings },
  { id: 'businesses', name: 'Businesses', group: 'Accounts', Icon: ContactsIcon, C: BusinessSettings },
  { id: 'contacts', name: 'Contacts', group: 'Accounts', Icon: ContactsIcon, C: ContactsSettings },
  { id: 'sending', name: 'Sending', group: 'Email', Icon: SentIcon, C: SendingSettings },
  { id: 'templates', name: 'Templates', group: 'Email', Icon: TemplateIcon, C: () => <><h2>Templates</h2><TemplatesView embedded /></> },
  { id: 'newsletters', name: 'Newsletters', group: 'Email', Icon: ReadLaterIcon, C: () => <><h2>Newsletters</h2><NewsletterSettings /></> },
  { id: 'leads', name: 'Leads', group: 'Email', Icon: ContactsIcon, C: LeadSettings },
  { id: 'notifications', name: 'Notifications', group: 'Notifications', Icon: BellIcon, C: NotificationSettings },
  { id: 'alerts', name: 'Alerts', group: 'Notifications', Icon: BellIcon, C: AlertsSettings },
  { id: 'labels', name: 'Labels', group: 'Organisation', Icon: TagIcon, C: LabelSettings },
  { id: 'rules', name: 'Rules', group: 'Organisation', Icon: RulesIcon, C: RulesSettings },
  { id: 'filters', name: 'Filters', group: 'Organisation', Icon: FilterIcon, C: FilterSettings },
  { id: 'ai', name: 'AI', group: 'AI & automation', Icon: SparkleIcon, C: AiSettings },
  { id: 'automation', name: 'Import', group: 'AI & automation', Icon: ImportIcon, C: AutomationSettings },
  { id: 'security', name: 'Security', group: 'System & security', Icon: LockIcon, C: SecuritySettings },
  { id: 'encryption', name: 'Encryption', group: 'System & security', Icon: KeyIcon, C: EncryptionSettings },
  { id: 'devices', name: 'Devices', group: 'System & security', Icon: DevicesIcon, C: DevicesSettings },
  { id: 'integrations', name: 'Integrations', group: 'System & security', Icon: CloudIcon, C: IntegrationsSettings },
  { id: 'users', name: 'Users', group: 'System & security', Icon: UsersIcon, C: UserSettings, admin: true },
  { id: 'backup', name: 'Backup', group: 'System & security', Icon: BackupIcon, C: BackupSettings, admin: true },
  { id: 'archives', name: 'Archives', group: 'System & security', Icon: BackupIcon, C: ArchivesSettings, admin: true },
  { id: 'storage', name: 'Storage', group: 'System & security', Icon: CloudIcon, C: StorageSettings },
  { id: 'health', name: 'Health', group: 'System & security', Icon: HealthIcon, C: HealthSettings },
  { id: 'logs', name: 'Logs', group: 'System & security', Icon: LogsIcon, C: LogsSettings },
  { id: 'audit', name: 'Audit log', group: 'System & security', Icon: AuditIcon, C: AuditSettings },
];
export const SETTINGS_TABS = TABS.map((t) => ({ id: t.id, name: t.name, group: t.group, admin: t.admin }));

/** Manual page that explains each Settings tab (opened by the ? beside the tab title). */
export const TAB_HELP: Record<string, string> = {
  general: '01-getting-started', appearance: '01-getting-started', mailboxes: '05-accounts-providers',
  businesses: '18-businesses', sending: '25-sending-receiving', labels: '02-reading-organizing',
  templates: '04-composing', notifications: '13-notifications', security: '12-security', encryption: '23-encryption',
  rules: '06-ai-automation', automation: '06-ai-automation', filters: '26-stopping-unwanted-senders', ai: '06-ai-automation',
  integrations: '20-integrations', leads: '21-leads', contacts: '32-contacts', devices: '08-devices-contacts',
  health: '15-health', alerts: '31-alerts', logs: '10-troubleshooting', audit: '22-audit-log', storage: '17-storage', backup: '11-backup-restore', archives: '30-viewing-old-mail',
  users: '29-administrator', newsletters: '02-reading-organizing',
};

export const VIEWER_TABS = new Set(['general', 'mailboxes', 'labels', 'notifications', 'appearance', 'security', 'alerts', 'audit', 'storage', 'backup', 'archives', 'health', 'logs', 'users']);

export default function Settings({ tab }: { tab: string }) {
  const logout = useSession((s) => s.logout);
  const isAdmin = useSession((s) => s.user?.role === 'admin');
  const viewing = useSession((s) => s.mode === 'viewing');
  const id = tab === 'accounts' ? 'mailboxes' : tab;
  const tabs = TABS.filter((t) => (!t.admin || isAdmin) && (!viewing || VIEWER_TABS.has(t.id)))
    .map((t) => viewing && t.id === 'mailboxes' ? { ...t, name: 'IMAP backup', C: ImapBackupSettings } : t);
  const groups = [...new Set(tabs.map((t) => t.group))];
  const current = tabs.find((t) => t.id === id) ?? tabs[0]!;
  const route = useRouter((state) => state.route);
  const disposable = !viewing && route.page === 'settings' && route.section === 'disposable';
  useEffect(() => {
    if (disposable && location.pathname === '/settings/disposable') {
      navigate({ page: 'settings', tab: 'mailboxes', section: 'disposable' }, { replace: true });
    }
  }, [disposable]);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = location.hash.slice(1);
    if (current.id === 'general') {
      const moved = id === 'browser-push' ? 'notifications'
        : !viewing && ['send-countdown', 'open-tracking'].includes(id) ? 'sending' : null;
      if (moved) {
        navigate('/settings/' + moved + location.hash, { replace: true });
        return;
      }
    }
    const panel = content.current;
    if (!panel) return;
    panel.scrollTo(0, 0);
    if (!id) return;
    const jump = () => {
      const target = document.getElementById(id);
      if (!target || !panel.contains(target)) return false;
      for (let element: HTMLElement | null = target; element && element !== panel; element = element.parentElement) {
        if (element instanceof HTMLDetailsElement) element.open = true;
      }
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
      return true;
    };
    if (jump()) return;
    const observer = new MutationObserver(() => { if (jump()) observer.disconnect(); });
    observer.observe(panel, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [route, current.id, viewing]);
  const openTab = (id: string) => navigate({ page: 'settings', tab: id });
  const back = () => navigate({ page: 'mail', scope: scopeToSlug(useMail.getState().scope, useMail.getState().overview), folder: 'inbox' });

  return (
    <section className="page settings-page">
      <nav className="settings-nav" aria-label="Settings">
        <SettingsSearch tabs={tabs} isAdmin={isAdmin} viewing={viewing} />
        <button className="side-item back-to-mail" onClick={back}><BackIcon className="glyph" /><span className="name">Back to mail</span></button>
        <select className="text-input settings-section-select" aria-label="Settings section" value={current.id} onChange={(e) => openTab(e.target.value)}>
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {tabs.filter((t) => t.group === group).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </optgroup>
          ))}
        </select>
        {tabs.map((t, i) => (
          <Fragment key={t.id}>
            {(i === 0 || tabs[i - 1]!.group !== t.group) && <div className="settings-nav-group">{t.group}</div>}
            <button className={`side-item settings-tab ${current.id === t.id ? 'active' : ''}`} aria-current={current.id === t.id ? 'page' : undefined} onClick={() => openTab(t.id)}>
              <t.Icon className="glyph" />
              <span className="name">{t.name}</span>
            </button>
          </Fragment>
        ))}
        <div className="settings-nav-foot">
          <button className="side-item" onClick={() => void logout()}><LogoutIcon className="glyph" /><span className="name">Log out</span></button>
          <a className="icon-btn" title="Help — the user manual" aria-label="Help" href="/help" target="_blank" rel="noopener noreferrer"><HelpIcon size={18} /></a>
          <button className="icon-btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => useUi.getState().set({ shortcutsOpen: true })}><KeyboardIcon size={18} /></button>
        </div>
      </nav>
      <div className="settings-content" ref={content}>
        <a className="icon-btn settings-help-btn" title={`Help for ${current.name}`} aria-label={`Help for ${current.name}`}
          href={viewing && current.id === 'mailboxes' ? '/help/30-viewing-old-mail' : disposable ? '/help/16-disposable' : TAB_HELP[current.id] ? `/help/${TAB_HELP[current.id]}` : '/help'} target="_blank" rel="noopener noreferrer"><HelpIcon size={18} /></a>
        <current.C />
      </div>
    </section>
  );
}
