import Link from "next/link";
import { LogIn } from "lucide-react";

import { UserMenu } from "@/components/auth/UserMenu";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth-helpers";
import { cn } from "@/lib/utils";

export async function AuthNav() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <Link
        href="/login"
        className={cn(
          buttonVariants({ variant: "default", size: "sm" }),
          "gap-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        )}
      >
        <LogIn className="size-3.5" aria-hidden="true" />
        <span>Sign In</span>
      </Link>
    );
  }

  return <UserMenu user={user} />;
}
