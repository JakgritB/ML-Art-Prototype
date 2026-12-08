---
status: accepted
---

# Use Supabase Realtime Broadcast for Audience QR Voting

Zombie Vote synchronizes live audience votes from Voter phones to the Host Screen using Supabase Realtime Broadcast, paired with a built-in simulated-vote fallback for offline or solo demos.

## Considered Options

- **Vercel Functions WebSockets**: Rejected because the Vercel Hobby plan caps function duration at 300 seconds and isolates connections per instance, requiring an additional pub/sub store.
- **PeerJS / WebRTC**: Rejected because campus Wi-Fi networks frequently enforce Symmetric NAT or block UDP, breaking free STUN connections without a paid TURN relay on port 443.
- **Cloudflare Workers + Durable Objects (`PartyServer`)**: Viable for authoritative server state in full stage production, but deferred to keep the prototype within a single Next.js/Vercel deployment with zero separate backend infrastructure.

## Consequences

- Requires one free Supabase project and public client environment variables in Vercel; the Host Screen acts as the authoritative game state owner and throttles broadcast updates to stay well within free-tier message limits.
