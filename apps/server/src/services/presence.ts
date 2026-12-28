export type PresenceRoom={gameId:string;userIds:string[]};
export function aggregatePresence(onlineIds:string[],arcadeIds:string[],waitingRooms:PresenceRoom[],matches:PresenceRoom[]){
  const matchUsers=new Set(matches.flatMap(room=>room.userIds));
  const allOnline=new Set([...onlineIds,...matchUsers]);
  const online=new Set(onlineIds);
  const arcade=new Set(arcadeIds.filter(id=>online.has(id)));
  const byGame=new Map<string,Set<string>>();
  for(const room of waitingRooms)for(const id of room.userIds)if(arcade.has(id)){
    const players=byGame.get(room.gameId)??new Set<string>();players.add(id);byGame.set(room.gameId,players);
  }
  for(const room of matches)for(const id of room.userIds){
    const players=byGame.get(room.gameId)??new Set<string>();players.add(id);byGame.set(room.gameId,players);
  }
  return {totalOnline:allOnline.size,arcadeOnline:new Set([...arcade,...matchUsers]).size,
    activePlayers:matchUsers.size,activeRooms:waitingRooms.length+matches.length,activeMatches:matches.length,
    onlineByGame:Object.fromEntries([...byGame].map(([game,players])=>[game,players.size]))};
}
