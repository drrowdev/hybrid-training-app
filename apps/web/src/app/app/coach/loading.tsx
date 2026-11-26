import { Skeleton, SkeletonCard } from "@/components/skeleton/Skeleton";

/** The coach page's outline: who it is, then the conversation. */
export default function CoachLoading() {
  return (
    <div style={{ padding: "16px 0", display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <Skeleton w={56} h={56} r={999} />
        <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
          <Skeleton w={96} h={24} r={8} />
          <Skeleton w={140} h={12} />
        </div>
        <Skeleton w={150} h={40} r={10} />
      </div>
      <SkeletonCard h={260} padding={20}>
        <Skeleton w={120} h={12} />
        <Skeleton h={14} />
        <Skeleton w="92%" h={14} />
        <Skeleton w="80%" h={14} />
      </SkeletonCard>
    </div>
  );
}
