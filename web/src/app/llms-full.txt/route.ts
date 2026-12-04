import { llmsFullText } from "@/lib/llms";
import { PUBLIC_ORIGIN } from "@/lib/site";

// Reads nothing from the request or the database, so it's prerendered at build and served from the CDN.
export function GET() {
  return new Response(llmsFullText(PUBLIC_ORIGIN), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
