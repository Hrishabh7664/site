import { create } from 'zustand';
import { sectionThemes, type SectionKey, type SectionTheme } from './sectionThemes';
interface ThemeStore { current: SectionKey; setSection: (key: SectionKey) => void; theme: () => SectionTheme; }
export const useSectionTheme = create<ThemeStore>((set,get)=>({current:'feed',setSection:(key)=>set({current:key}),theme:()=>sectionThemes[get().current]}));
