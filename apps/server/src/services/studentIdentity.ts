import { randomInt } from 'node:crypto';

const technologyWords = [
  'Binary', 'Kernel', 'Pixel', 'Quantum', 'Cyber', 'Docker', 'Cache', 'Byte',
  'Circuit', 'Vector', 'Syntax', 'Matrix', 'Cloud', 'Codec', 'Cipher', 'Stream',
  'Neural', 'Socket', 'Router', 'Lambda', 'Packet', 'Script', 'Module', 'Widget',
  'Sensor', 'Photon', 'Crypto', 'Logic', 'Servo', 'Orbit', 'Laser', 'Nano',
  'Micro', 'Macro', 'Data', 'Disk', 'Fiber', 'Proxy', 'Token', 'Thread',
  'Query', 'Bitwise', 'Runtime', 'Compile', 'Debug', 'Stack', 'Linux', 'Python',
  'Rust', 'Swift', 'Kotlin', 'React', 'Canvas', 'Mesh', 'Shader', 'Frame',
  'Render', 'Vertex', 'Cluster', 'Server', 'Client', 'Device', 'Engine', 'Buffer'
] as const;
const animalWords = [
  'Tiger', 'Wolf', 'Fox', 'Panda', 'Falcon', 'Lion', 'Otter', 'Dragon',
  'Lynx', 'Badger', 'Eagle', 'Raven', 'Gecko', 'Koala', 'Bison', 'Cobra',
  'Heron', 'Finch', 'Yak', 'Bear', 'Moose', 'Whale', 'Shark', 'Robin',
  'Beaver', 'Viper', 'Turtle', 'Lizard', 'Pigeon', 'Sparrow', 'Jaguar', 'Cheetah',
  'Puma', 'Swan', 'Owl', 'Deer', 'Lemur', 'Mantis', 'Beetle', 'Macaw',
  'Toucan', 'Orca', 'Dolphin', 'Penguin', 'Marmot', 'Weasel', 'Ferret', 'Stoat',
  'Tapir', 'Ibex', 'Gazelle', 'Impala', 'Camel', 'Alpaca', 'Monkey', 'Baboon',
  'Gorilla', 'Sloth', 'Boar', 'Wombat', 'Kestrel', 'Pelican', 'Puffin', 'Antelope'
] as const;

export function realNameFromCollegeEmail(firstName: string, lastName?: string) {
  const capitalize = (part: string) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
  return lastName?`${capitalize(firstName)} ${capitalize(lastName)}`:capitalize(firstName);
}

export function generatedVisibleName(attempt: number) {
  const technology = technologyWords[randomInt(technologyWords.length)];
  const animal = animalWords[randomInt(animalWords.length)];
  // A suffix expands the name space after repeated collisions without changing
  // the technology + animal identity format or exceeding the 20-character limit.
  const suffix = attempt < 8 ? '' : String(randomInt(1000, 10000));
  return `${technology}${animal}${suffix}`;
}

export function isVisibleNameConflict(cause: unknown) {
  const error = cause as { code?: string; constraint?: string };
  return error?.code === '23505' && error.constraint === 'users_visible_name_unique';
}

export async function createWithGeneratedVisibleName<T>(create: (visibleName: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 32; attempt++) {
    try { return await create(generatedVisibleName(attempt)); }
    catch (cause) {
      const error = cause as { code?: string; constraint?: string };
      if (isVisibleNameConflict(cause) || (error?.code === '23505' && error.constraint === 'users_username_key')) continue;
      throw cause;
    }
  }
  throw new Error('VISIBLE_NAME_UNAVAILABLE');
}
