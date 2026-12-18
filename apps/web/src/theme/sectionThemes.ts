export type SectionKey = 'feed' | 'communities' | 'personal' | 'gaming' | 'confessions' | 'college-corner' | 'tech-club' | 'leaderboards';
export interface SectionTheme { key: SectionKey; label: string; pageBg: string; chromeBg: string; chromeBorder: string; textPrimary: string; textMuted: string; accent: string; accentSoft: string; radius: string; }
export const sectionThemes: Record<SectionKey, SectionTheme> = {
  feed:{key:'feed',label:'Feed',pageBg:'#f8fafc',chromeBg:'#ffffff',chromeBorder:'#e2e8f0',textPrimary:'#0f172a',textMuted:'#64748b',accent:'#635bdb',accentSoft:'#eeedff',radius:'18px'},
  communities:{key:'communities',label:'Communities',pageBg:'#fff7ed',chromeBg:'#fffaf1',chromeBorder:'#fed7aa',textPrimary:'#292524',textMuted:'#78716c',accent:'#ea580c',accentSoft:'#ffedd5',radius:'24px'},
  personal:{key:'personal',label:'Personal',pageBg:'#fbf7f2',chromeBg:'#f5efe6',chromeBorder:'#e7ddd0',textPrimary:'#443b36',textMuted:'#887d73',accent:'#dd7088',accentSoft:'#fce9ec',radius:'28px'},
  gaming:{key:'gaming',label:'Gaming',pageBg:'#0a0a0f',chromeBg:'#11111a',chromeBorder:'#34364d',textPrimary:'#f6f6ff',textMuted:'#999bb3',accent:'#53d8e8',accentSoft:'#182e34',radius:'14px'},
  confessions:{key:'confessions',label:'Confessions',pageBg:'#1a0b2e',chromeBg:'#120720',chromeBorder:'#3d2458',textPrimary:'#f7f0ff',textMuted:'#bd9cd3',accent:'#c084fc',accentSoft:'#32164a',radius:'22px'},
  'college-corner':{key:'college-corner',label:'College Corner',pageBg:'#f5f0e6',chromeBg:'#ede6d6',chromeBorder:'#d7c8a8',textPrimary:'#30291e',textMuted:'#7d705a',accent:'#86621d',accentSoft:'#eee2c4',radius:'8px'},
  'tech-club':{key:'tech-club',label:'Tech Club',pageBg:'#0d1117',chromeBg:'#010409',chromeBorder:'#30363d',textPrimary:'#e6edf3',textMuted:'#8b949e',accent:'#3fdb91',accentSoft:'#10281e',radius:'8px'},
  leaderboards:{key:'leaderboards',label:'Leaderboards',pageBg:'#faf6ef',chromeBg:'#fffdf9',chromeBorder:'#f0dfb0',textPrimary:'#292622',textMuted:'#82786b',accent:'#bd8212',accentSoft:'#f9efd3',radius:'18px'},
};
