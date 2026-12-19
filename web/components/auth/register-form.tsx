"use client";

import Link from "next/link";
import { Loader2, AlertCircle, Headphones, Mail } from "lucide-react";
import { motion } from "framer-motion";

import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SUPPORT_EMAIL } from "@/lib/constants";
import { StoreDetails } from "./register-form-fields/store-details";
import { PersonalDetails } from "./register-form-fields/personal-details";
import { CloudAuth } from "./register-form-fields/cloud-auth";
import { LocalPosAuth } from "./register-form-fields/local-pos-auth";
import { useRegisterForm } from "./hooks/use-register-form";

export function RegisterForm() {
  const { form, loading, error, registrationPaused, onSubmit } = useRegisterForm();

  if (registrationPaused) {
    return (
      <div className="w-full space-y-6 text-center">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-6 space-y-3">
          <h3 className="text-xl font-semibold text-white">
            Account Creation Is By Request
          </h3>
          <p className="text-sm text-gray-300 leading-relaxed">
            Self-serve signups are currently paused while we onboard new businesses directly. Contact our team and we&apos;ll set up your store for you.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button asChild className="flex-1 h-11 font-semibold">
            <Link href="/support">
              <Headphones className="mr-2 h-4 w-4" />
              Contact Support
            </Link>
          </Button>
          <Button
            asChild
            variant="outline"
            className="flex-1 h-11 bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
          >
            <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("New DumosRx Account Request")}`}>
              <Mail className="mr-2 h-4 w-4" />
              Email Us
            </a>
          </Button>
        </div>

        <p className="text-sm text-gray-400">
          Already registered?{" "}
          <Link href="/login" className="font-bold text-accent/80 hover:text-accent transition-colors">
            Sign In
          </Link>
        </p>
      </div>
    );
  }


  const container = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.05,
        delayChildren: 0.1,
      },
    },
  };

  const item = {
    hidden: { opacity: 0, y: 10 },
    show: { opacity: 1, y: 0 },
  };

  return (
    <div className="w-full">
      {error && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="mb-6"
        >
          <Alert
            variant="destructive"
            className="bg-destructive/10 border-destructive/20 text-destructive"
          >
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Registration Error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </motion.div>
      )}

      <Form {...form}>
        <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)}>
          <motion.div
            variants={container}
            initial="hidden"
            animate="show"
            className="space-y-4"
          >
            <StoreDetails form={form} itemVariant={item} />
            <PersonalDetails form={form} itemVariant={item} />
            <CloudAuth form={form} itemVariant={item} />
            <LocalPosAuth form={form} itemVariant={item} />

            <motion.div variants={item} className="pt-4">
              <Button
                type="submit"
                className="w-full h-12 text-lg font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/10 transition-all active:scale-[0.98]"
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                ) : (
                  "Create Secure Account"
                )}
              </Button>
            </motion.div>

            <motion.div variants={item} className="text-center pt-2">
              <p className="text-sm text-gray-500">
                Already registered?{" "}
                <Link
                  href="/login"
                  className="font-bold text-accent/80 hover:text-accent transition-colors cursor-pointer"
                >
                  Sign In
                </Link>
              </p>
            </motion.div>
          </motion.div>
        </form>
      </Form>
    </div>
  );
}
