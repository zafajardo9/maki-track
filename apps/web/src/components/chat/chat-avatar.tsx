import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/cn";
import { getInitials } from "@/lib/get-initials";

export function ChatAvatar({
  name,
  image,
  className,
}: {
  name: string;
  image: string | null;
  className?: string;
}) {
  // The name is always shown next to it, so the picture is decorative.
  return (
    <Avatar aria-hidden="true" className={cn("size-8", className)}>
      <AvatarImage src={image ?? ""} alt="" />
      <AvatarFallback className="text-[11px] font-medium">
        {getInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
