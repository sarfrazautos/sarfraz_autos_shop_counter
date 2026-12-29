import Image from "next/image";
import { SignUpForm } from "@/components/Authentication/signup-form";
import { BRANCH_LABEL, BRAND_NAME } from "@/lib/branch-config";

const SignUp = () => (
  <div className="flex min-h-screen w-full items-center justify-center p-4 sm:p-6 bg-background">
    <div className="w-full max-w-md px-8 py-10 sm:px-10 sm:py-12 rounded-2xl border bg-card shadow-lg sm:shadow-2xl/5">
      <Image
        src="/logo.png"
        alt="Shop Counter Logo"
        width={64}
        height={64}
        className="mx-auto h-14 w-auto object-contain"
        priority
      />
      <h1 className="mt-4 text-center font-bold text-2xl tracking-[-0.015em]">
        {BRAND_NAME} Portal
      </h1>
      {BRANCH_LABEL && (
        <div className="mt-2 flex justify-center">
          <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3 py-0.5 text-xs font-semibold text-primary">
            {BRANCH_LABEL}
          </span>
        </div>
      )}
      <p className="mt-1.5 text-center text-sm text-muted-foreground">
        Log in with your Admin or Staff account to access your assigned branch &amp; workspace
      </p>

      <div className="mt-8">
        <SignUpForm />
      </div>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        Secure role-based portal &bull; Only Admin-created accounts can log in
      </p>
    </div>
  </div>
);

export default SignUp;
