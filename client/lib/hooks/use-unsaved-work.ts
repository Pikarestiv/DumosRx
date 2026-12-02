import { useEffect } from "react";
import { registerUnsavedWork } from "@/lib/utils/reload-guard";

export function useUnsavedWork(isUnsaved: boolean) {
  useEffect(() => (isUnsaved ? registerUnsavedWork(() => true) : undefined), [isUnsaved]);
}
