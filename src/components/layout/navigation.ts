import {
  Backpack,
  Compass,
  Map,
  MessageCircle,
  Settings,
  Users,
  Store,
} from "lucide-react";

export const navigation = [
  { label: "Basecamp", href: "/dashboard", icon: Compass },
  { label: "Trips", href: "/dashboard/trips", icon: Map },
  { label: "Gear closet", href: "/dashboard/gear", icon: Backpack },
  { label: "Used gear", href: "/marketplace", icon: Store },
  { label: "Friends", href: "/dashboard/social", icon: Users },
  { label: "Messages", href: "/dashboard/messages", icon: MessageCircle },
];

export const settingsLink = {
  label: "Settings",
  href: "/dashboard/settings",
  icon: Settings,
};

export function isNavigationActive(pathname: string, href: string) {
  return href === "/dashboard"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

export const mobileNavigation = navigation.filter(
  (item) => item.href !== "/marketplace",
);
