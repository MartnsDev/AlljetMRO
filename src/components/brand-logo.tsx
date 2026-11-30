import Image from "next/image";
import { cn } from "@/lib/utils";
import { company } from "@/lib/company";

export function BrandLogo({
  subtitle = false,
  className,
}: {
  subtitle?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("brand-logo", className)}>
      <Image
        src={company.logo}
        loading="eager"
        width={300}
        height={70}
        sizes="(max-width: 760px) 160px, 190px"
        alt={company.name}
      />
      {subtitle && <small>{company.systemName}</small>}
    </span>
  );
}
