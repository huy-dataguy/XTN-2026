import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { AppConfig } from "./types";

export function useAppConfig() {
  return useQuery({
    queryKey: ["app-config"],
    queryFn: () => api<AppConfig>("/public/config"),
    staleTime: 60000,
  });
}

export function useGiftsEnabled() {
  return useAppConfig().data?.features?.gifts === true;
}

export function useNoelEnabled() {
  return useAppConfig().data?.features?.noel === true;
}
