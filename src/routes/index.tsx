import { createFileRoute } from "@tanstack/react-router";
import { Murmur } from "@/components/murmur";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <Murmur />;
}
