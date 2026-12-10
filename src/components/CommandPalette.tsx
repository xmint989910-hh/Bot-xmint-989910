import React from 'react';
import {
  Activity,
  BookOpen,
  Clock,
  CloudSun,
  Coins,
  Globe,
  ListChecks,
  MapPin,
  Newspaper,
  Repeat,
  Waypoints,
} from 'lucide-react';

export interface SlashCommandItem {
  name: string;
  usage: string;
  description: string;
  template: string;
  action?: 'tasks_tab' | 'set_location' | 'send_immediate' | 'insert';
  icon: React.ReactNode;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    name: 'plan',
    usage: '/plan <tujuan>',
    description: 'Pecah tujuan besar menjadi graf tugas (DAG)',
    template: '/plan ',
    action: 'insert',
    icon: <Waypoints className="h-4 w-4" />,
  },
  {
    name: 'tasks',
    usage: '/tasks',
    description: 'Buka tab Rencana & antrean tugas aktif',
    template: '/tasks',
    action: 'tasks_tab',
    icon: <ListChecks className="h-4 w-4" />,
  },
  {
    name: 'weather',
    usage: '/weather [kota]',
    description: 'Cek prakiraan cuaca langsung (Open-Meteo)',
    template: 'Bagaimana cuaca hari ini di ',
    action: 'insert',
    icon: <CloudSun className="h-4 w-4" />,
  },
  {
    name: 'news',
    usage: '/news [topik]',
    description: 'Ringkas berita terbaru (Google News RSS)',
    template: 'Berita terbaru tentang ',
    action: 'insert',
    icon: <Newspaper className="h-4 w-4" />,
  },
  {
    name: 'price',
    usage: '/price <koin>',
    description: 'Cek harga kripto live (CoinGecko)',
    template: 'Berapa harga BTC dan ETH hari ini?',
    action: 'insert',
    icon: <Coins className="h-4 w-4" />,
  },
  {
    name: 'kurs',
    usage: '/kurs [mata uang]',
    description: 'Cek kurs valuta asing terbaru',
    template: 'Berapa kurs USD ke IDR hari ini?',
    action: 'insert',
    icon: <Repeat className="h-4 w-4" />,
  },
  {
    name: 'quake',
    usage: '/quake',
    description: 'Cek info gempa terbaru (BMKG)',
    template: 'Apakah ada gempa terbaru dari BMKG hari ini?',
    action: 'send_immediate',
    icon: <Activity className="h-4 w-4" />,
  },
  {
    name: 'time',
    usage: '/time',
    description: 'Tampilkan waktu Jakarta (WIB) saat ini',
    template: 'Jam berapa sekarang di Jakarta (WIB)?',
    action: 'send_immediate',
    icon: <Clock className="h-4 w-4" />,
  },
  {
    name: 'wiki',
    usage: '/wiki <topik>',
    description: 'Cari ringkasan ensiklopedia (Wikipedia)',
    template: 'Jelaskan berdasarkan Wikipedia tentang ',
    action: 'insert',
    icon: <BookOpen className="h-4 w-4" />,
  },
  {
    name: 'web',
    usage: '/web <kueri>',
    description: 'Pencarian web langsung dengan sumber',
    template: 'Cari di web tentang ',
    action: 'insert',
    icon: <Globe className="h-4 w-4" />,
  },
  {
    name: 'setlocation',
    usage: '/setlocation',
    description: 'Gunakan GPS perangkat untuk cuaca lokal',
    template: '/setlocation',
    action: 'set_location',
    icon: <MapPin className="h-4 w-4" />,
  },
];

export function filterSlashCommands(query: string): SlashCommandItem[] {
  const clean = query.replace(/^\/+/, '').trim().toLowerCase();
  if (!clean) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.name.toLowerCase().includes(clean) ||
      cmd.description.toLowerCase().includes(clean),
  );
}

interface CommandPaletteProps {
  query: string;
  activeIndex: number;
  onSelect: (cmd: SlashCommandItem) => void;
  onHoverIndex: (idx: number) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  query,
  activeIndex,
  onSelect,
  onHoverIndex,
}) => {
  const items = filterSlashCommands(query);

  if (items.length === 0) {
    return (
      <div
        role="listbox"
        aria-label="Palet perintah"
        className="glass-strong mb-2 rounded-2xl p-3 text-xs text-[var(--ink-muted)]"
      >
        Tidak ada perintah yang cocok dengan <span className="font-mono text-[var(--ink)]">{query}</span>.
      </div>
    );
  }

  return (
    <div
      role="listbox"
      aria-label="Palet perintah slash"
      className="glass-strong mb-2 max-h-64 overflow-y-auto rounded-2xl p-1.5"
    >
      <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-subtle)]">
        <span>Perintah cepat</span>
        <span className="font-mono">↑↓ · Enter</span>
      </div>
      {items.map((cmd, idx) => {
        const active = idx === activeIndex;
        return (
          <button
            key={cmd.name}
            type="button"
            role="option"
            aria-selected={active}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelect(cmd)}
            className={`tap-spring flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
              active
                ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                : 'text-[var(--ink)] hover:bg-[var(--glass-inset)]'
            }`}
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                active
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {cmd.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-xs font-semibold text-[var(--ink)]">
                {cmd.usage}
              </span>
              <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                {cmd.description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
