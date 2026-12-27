// The cannabinoid product guide (what's in each balm, cream and oil, and how to use it safely). Printed QR codes and
// every link point here, so the guide can move without a reprint.
import { PRODUCT_GUIDE_URL } from "@/lib/install";

export const GET = () => Response.redirect(PRODUCT_GUIDE_URL, 302);
