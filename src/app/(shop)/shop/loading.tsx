import { Bone, ProductGridSkeleton } from "@/components/shop/skeleton";
import { Container } from "@/components/shop/ui";

export default function Loading() {
  return (
    <Container className="pt-5 sm:pt-8" role="status" aria-live="polite" aria-label="Loading">
      <Bone className="h-8 w-44 rounded" />
      <Bone className="mt-2 h-3 w-28 rounded" />
      <Bone className="mt-4 h-11 w-full rounded-none" />
      <ProductGridSkeleton className="mt-6" />
    </Container>
  );
}
