import { request } from './api';

export type PublicProfile = {
  id: string; username:string; visibleName: string | null; avatarUrl: string | null; flair:string|null; branch: string | null;
  admissionYear: number | null; academicYear: number | null; division: string | null; bio: string | null;
  campusElite?: boolean; achievements?:string[]; latestSgpa: number | null; latestSgpaSemester: number | null;
  interests: string[]; skills: string[];
};
export type OwnProfile = PublicProfile & {
  email: string; name: string | null; username: string; privacyProfile: 'college' | 'friends' | 'private';
  role: string; discoverByName: boolean; emailVerified: boolean; legacyApproved: boolean;
};
export type ProfilePatch = Partial<Pick<OwnProfile, 'visibleName' | 'division' | 'bio' | 'interests' | 'skills' | 'latestSgpa' | 'latestSgpaSemester' | 'privacyProfile' | 'discoverByName'>>;
export type SearchProfile = Pick<PublicProfile, 'id' | 'visibleName' | 'flair' | 'branch' | 'admissionYear' | 'avatarUrl'>;

export const profileApi = {
  me: () => request<OwnProfile>('/profile/me'),
  get: (id: string) => request<PublicProfile>(`/profile/${encodeURIComponent(id)}`),
  update: (body: ProfilePatch) => request<OwnProfile>('/profile/me', { method: 'PATCH', body: JSON.stringify(body) }),
  search: (q: string, signal?: AbortSignal) => request<{ items: SearchProfile[] }>(`/profile/search?q=${encodeURIComponent(q)}`, { signal })
};
