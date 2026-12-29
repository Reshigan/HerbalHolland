"use client";
// The rep app's first-run tour (the shared AppTour). Help can show it again.
import { AppTour, TourButton as Again } from "@/components/ui/app-tour";
import { REP_TOUR } from "@/lib/rep-help";

export const TourButton = () => <Again name="rep" />;
export const Tour = () => <AppTour name="rep" steps={REP_TOUR} />;
