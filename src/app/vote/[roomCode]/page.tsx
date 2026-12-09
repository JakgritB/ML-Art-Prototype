import { VoterScreen } from '@/components/zombie-vote/VoterScreen';
import { normalizeRoomCode } from '@/lib/zombie-vote/room-transport';

export default async function VoteRoomPage({
  params,
}: {
  params: Promise<{ roomCode: string }>;
}) {
  const { roomCode } = await params;
  return <VoterScreen roomCode={normalizeRoomCode(roomCode)} />;
}
