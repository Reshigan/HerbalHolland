"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The inbox has just been read: draw the tabs again so the unread badge goes. */
export function InboxSeen() {
  const router = useRouter();
  useEffect(() => router.refresh(), [router]);
  return null;
}
