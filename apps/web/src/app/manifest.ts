import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Agentic OS",
    short_name: "Agentic OS",
    description: "Your agents, tasks and memory in one place",
    start_url: "/",
    display: "standalone",
    background_color: "#eef1f4",
    theme_color: "#14213d",
  };
}
