import type { Community, Student } from './types';
export const students: Student[] = [
 {id:'s1',name:'Aarav Mehta',avatar:'AM',branch:'IT',year:2,flairs:['verified','community-contributor'],online:true},
 {id:'s2',name:'Riya Shah',avatar:'RS',branch:'CE',year:3,flairs:['verified','academic-excellence'],online:true},
 {id:'s3',name:'Kabir Joshi',avatar:'KJ',branch:'EXTC',year:2,flairs:['gaming-champion'],online:true},
 {id:'s4',name:'Mira Kulkarni',avatar:'MK',branch:'IT',year:4,flairs:['campus-elite'],online:false},
];
export const communities: Community[] = [
 {id:'it2',name:'IT · Second Year',description:'Notes, labs, and everything SE IT.',memberCount:84,isPrivate:false,academicAuto:true,members:['s1','s4'],joined:true},
 {id:'cem',name:'TSD CEM · All Students',description:'One campus, every class, all together.',memberCount:612,isPrivate:false,academicAuto:true,members:['s1','s2'],joined:true},
 {id:'hack',name:'Hack Night',description:'Build things, break things, learn together.',memberCount:128,isPrivate:false,academicAuto:false,members:['s2','s3']},
 {id:'games',name:'After Class Gaming',description:'Find your next teammate on campus.',memberCount:203,isPrivate:false,academicAuto:false,members:['s1','s3']},
 {id:'design',name:'Design Studio',description:'A friendly corner for visual thinkers.',memberCount:76,isPrivate:false,academicAuto:false,members:['s2','s4']},
 {id:'placements',name:'Placement Prep',description:'Interview practice and peer support.',memberCount:190,isPrivate:false,academicAuto:false,members:['s1','s2']},
];
export const posts = [
 {author:'Riya Shah',community:'IT · Second Year',time:'12 min ago',content:'Our OS lab notes are finally organized by experiment. Sharing the folder here in case it saves someone a late night 📚',votes:42,comments:8,avatar:'RS',color:'lavender'},
 {author:'Aarav Mehta',community:'Hack Night',time:'38 min ago',content:'We shipped the first version of our campus bus tracker today. Looking for two people to help test it this week.',votes:28,comments:13,avatar:'AM',color:'mint'},
 {author:'Anonymous student',community:'TSD CEM · All Students',time:'1 hr ago',content:'To the person who keeps leaving kind notes in the library books: you make this place feel smaller in the best way.',votes:86,comments:21,avatar:'?',color:'peach'},
 {author:'Kabir Joshi',community:'After Class Gaming',time:'2 hrs ago',content:'Friday tournament signups are open. Bring a friend, all skill levels welcome 🎮',votes:19,comments:4,avatar:'KJ',color:'blue'},
];
export const confessions = ['I still call my mom after every exam, even when I know it went badly.','Someone in my class quietly helps everyone before tests. I hope you know we notice.','I joined this college knowing nobody. The person who saved me a seat on day one is still my closest friend.'];
export const nestedComments = [{id:'c1',parentId:null,content:'There is something lovely about knowing who is on your side.',author:'mango_tree',replies:[{id:'c2',parentId:'c1',content:'It really does make a difference.',author:'late.library',replies:[{id:'c3',parentId:'c2',content:'A small kindness can carry a whole week.',author:'bluehour',replies:[{id:'c4',parentId:'c3',content:'Saving this for a tough day. Thank you.',author:'anonymous',replies:[]}]}]}]}];
