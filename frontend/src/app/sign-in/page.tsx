import type { Metadata } from "next";
import { Suspense } from "react";

import { SignInForm } from "@/components/sign-in-form";

export const metadata: Metadata = {
  title: "Sign in - eRecall",
};

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="app-height bg-frame" aria-busy="true" />}>
      <SignInForm />
    </Suspense>
  );
}
