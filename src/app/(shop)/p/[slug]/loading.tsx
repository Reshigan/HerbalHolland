import { Bone } from "@/components/shop/skeleton";
import { Container } from "@/components/shop/ui";

// The product page's shape while it loads: the photo across the top on a phone, beside the buy area from 640 px.
export default function Loading() {
  return (
    <Container className="sm:pt-12" role="status" aria-live="polite" aria-label="Loading product">
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-x-14">
        <Bone className="aspect-[3/2] rounded-none max-sm:-mx-4 sm:aspect-square" />
        <div className="space-y-4">
          <Bone className="h-3 w-40 rounded-[3px]" />
          <Bone className="h-14 w-3/4 rounded-[3px]" />
          <Bone className="h-8 w-28 rounded-[3px]" />
          <div className="space-y-px pt-2 max-sm:-mx-4">
            <Bone className="h-12 w-full rounded-none" />
            <Bone className="h-12 w-full rounded-none" />
          </div>
          <Bone className="h-14 w-full rounded-[3px]" />
        </div>
      </div>
    </Container>
  );
}
