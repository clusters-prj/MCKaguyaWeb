"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * 活動終了後も残している（当時のままの）ページの上に出す、細いお知らせ帯。
 * トップとアーカイブは、それ自体が終了後の内容なので出さない。
 */
export function ClosureBanner({
  text,
  linkLabel,
}: {
  text: string;
  linkLabel: string;
}) {
  const pathname = usePathname() ?? "/";
  if (pathname === "/" || pathname.startsWith("/archive")) return null;

  return (
    <aside className="closure-banner" role="note">
      <span>{text}</span>
      <Link href="/archive">
        {linkLabel}
        <span aria-hidden="true"> ↗</span>
      </Link>
    </aside>
  );
}
