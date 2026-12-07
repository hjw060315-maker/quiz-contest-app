import type { NextConfig } from "next";

// cacheComponents는 끈다: 모든 화면이 로그인 쿠키와 "지금" 시각에 따라 달라지므로
// 캐시할 것이 없고, 캐시가 남으면 지난 상태(정답 공개 전/후 등)가 보일 위험이 있다.
const nextConfig: NextConfig = {};

export default nextConfig;
