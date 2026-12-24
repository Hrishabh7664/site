# Friends and blocking

`0009_social_graph.sql` adds directed friend requests, normalized friendship pairs, directional blocks, and user reports. Database checks reject self-relationships and unique indexes prevent duplicate active requests and friendships. Request acceptance and blocking use transactions with a pair lock so a concurrent block cannot leave a new friendship or pending request behind.

Only a request receiver can accept or reject; only its sender can cancel. Blocking removes an existing friendship and cancels requests in both directions. Unblocking does not restore either. The API exposes friend lists, incoming and outgoing requests, relationship status, mutual friends, blocks, and report submission. It never returns real names or email addresses in social lists.

Friends-only profiles are visible to accepted friends and their owner. Private profiles remain owner-only. Blocked pairs cannot view each other's profiles, search results, posts, anonymous posts, comments, or post attachments. Community member previews and lists honor friends-only privacy and blocking. Messaging and recommendations will use the same restrictions when those modules are implemented.
