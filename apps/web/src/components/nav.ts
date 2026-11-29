import type { IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName };

/** Sidebar groups. */
export const NAV: { title: string; items: NavItem[] }[] = [
  { title: "", items: [{ href: "/home", label: "Workspace", icon: "home" }] },
  { title: "Sync", items: [
    { href: "/connections", label: "Connections", icon: "plug" },
    { href: "/pipelines", label: "Pipelines", icon: "pipeline" },
  ] },
  { title: "Analyze", items: [
    { href: "/sql", label: "SQL editor", icon: "code" },
  ] },
  { title: "Manage", items: [
    { href: "/personal-data", label: "Personal data", icon: "shield" },
    { href: "/settings", label: "Settings", icon: "settings" },
  ] },
];
/** Pages reached from a tab on their sidebar item. Their URLs stay as they were. */
export const SECTIONS: { parent: string; pages: (NavItem & { admin?: boolean })[] }[] = [
  { parent: "/pipelines", pages: [{ href: "/pipelines", label: "Pipelines", icon: "pipeline" }, { href: "/exports", label: "Exports", icon: "upload" }, { href: "/runs", label: "Run history", icon: "history" }] },
  { parent: "/settings", pages: [{ href: "/settings", label: "Settings", icon: "settings" }, { href: "/members", label: "Members and audit", icon: "people", admin: true }] },
];
export const sectionOf = (path: string) => SECTIONS.find((s) => s.pages.some((p) => p.href === path));
export const parentOf = (path: string) => SECTIONS.find((s) => s.pages.some((p) => path === p.href || path.startsWith(`${p.href}/`)))?.parent ?? path;
export const ALL_NAV = NAV.flatMap((g) => g.items);
export const navFor = (path: string) => ALL_NAV.find((n) => n.href === path || path.startsWith(`${n.href}/`));
