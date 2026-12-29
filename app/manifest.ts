import type { MetadataRoute } from "next";

/** Lets phones and desktops install the site as an app with its own icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Within",
    short_name: "Within",
    description: "Set monthly spending limits, log expenses, and review how each month went.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#3b1c46",
    theme_color: "#3b1c46",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Add an expense", url: "/app" },
      { name: "Review the month", url: "/app/review" },
    ],
  };
}
