"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  RiDraftLine,
  RiFileTextLine,
  RiFolderOpenLine,
  RiShieldCheckLine,
  RiUserHeartLine,
  RiVoiceprintLine,
} from "@create-ui/assets/icons";
import { cn } from "@/lib/utils";

const items = [
  { href: "/workspace", label: "Workspace", Icon: RiFolderOpenLine },
  { href: "/intake", label: "Guided intake", Icon: RiDraftLine },
  { href: "/comparison", label: "Report view", Icon: RiFileTextLine },
  { href: "/handoff", label: "Review status", Icon: RiShieldCheckLine },
  { href: "/voice-development", label: "Voice guide", Icon: RiVoiceprintLine },
  { href: "/advisor", label: "Advisor", Icon: RiUserHeartLine },
] as const;

export default function ProductNav() {
  const pathname = usePathname();
  return (
    <div className="border-b border-light bg-static/75 backdrop-blur-sm">
      <nav
        aria-label="Product sections"
        className="mx-auto flex w-full max-w-[1160px] items-center gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-ui-control-sm font-medium transition-colors duration-150 ease-out outline-2 outline-transparent focus-visible:outline-primary-base",
                active
                  ? "bg-primary-weak text-primary-strong font-semibold"
                  : "text-placeholder hover:bg-weak hover:text-strongest"
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
