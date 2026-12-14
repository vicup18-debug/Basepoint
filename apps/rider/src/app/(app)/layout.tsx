"use client";

import { Button } from "@sidi/ui";
import { Loading, ui } from "@/components/ui";
import { RiderProvider } from "@/lib/rider";

function Retry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className={ui.loading}>
      <p>{message}</p>
      <Button size="large" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** Signed-in screens: loads the rider, polls for new deliveries. */
export default function RiderAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RiderProvider fallback={<Loading />} Retry={Retry}>
      {children}
    </RiderProvider>
  );
}
