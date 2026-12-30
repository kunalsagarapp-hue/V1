import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

export const GoogleLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      fill="#EA4335"
    />
  </svg>
);

export const GitHubLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

export const NodeJsLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M12 1.8L20.8 6.9V17.1L12 22.2L3.2 17.1V6.9L12 1.8Z"
      fill="#5FA04E"
    />
    <path
      d="M12 5.2L17.9 8.6V15.4L12 18.8L6.1 15.4V8.6L12 5.2Z"
      fill="#111113"
    />
    <path
      d="M12 7.5V16.5M9.2 9.4L14.8 14.6M14.8 9.4L9.2 14.6"
      stroke="#5FA04E"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const NextJsLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" fill="#FFFFFF" />
    <path
      d="M9.1 16.5V8.1L17.2 18.5"
      stroke="#09090B"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M15.2 8.1V13.4" stroke="#09090B" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const ExpressLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="2" y="4" width="20" height="16" rx="4" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M6.5 12H10.5C10.5 10.3 9.6 9.3 8.5 9.3C7.3 9.3 6.5 10.4 6.5 12ZM6.5 12C6.5 13.7 7.4 14.7 8.7 14.7C9.5 14.7 10.1 14.3 10.4 13.8"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M13 9.5L17.5 14.5M17.5 9.5L13 14.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const PythonLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M11.9 2C8.7 2 8.9 3.4 8.9 3.4V5.9H12.1V6.7H7.3C7.3 6.7 5 6.4 5 9.7C5 13 7 12.9 7 12.9H8.3V10.9C8.3 10.9 8.2 8.9 10.2 8.9H13.7C13.7 8.9 15.5 8.9 15.5 7.1V3.8C15.5 3.8 15.8 2 11.9 2ZM10.2 3.3C10.6 3.3 10.9 3.6 10.9 4C10.9 4.4 10.6 4.7 10.2 4.7C9.8 4.7 9.5 4.4 9.5 4C9.5 3.6 9.8 3.3 10.2 3.3Z"
      fill="#3776AB"
    />
    <path
      d="M12.1 22C15.3 22 15.1 20.6 15.1 20.6V18.1H11.9V17.3H16.7C16.7 17.3 19 17.6 19 14.3C19 11 17 11.1 17 11.1H15.7V13.1C15.7 13.1 15.8 15.1 13.8 15.1H10.3C10.3 15.1 8.5 15.1 8.5 16.9V20.2C8.5 20.2 8.2 22 12.1 22ZM13.8 20.7C13.4 20.7 13.1 20.4 13.1 20C13.1 19.6 13.4 19.3 13.8 19.3C14.2 19.3 14.5 19.6 14.5 20C14.5 20.4 14.2 20.7 13.8 20.7Z"
      fill="#FFD43B"
    />
  </svg>
);

export const GoLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="1.5" y="5" width="21" height="14" rx="4" fill="#00ADD8" />
    <path
      d="M10.4 10.2C9.8 9.7 9 9.5 8.1 9.5C6.2 9.5 4.8 10.7 4.8 12.2C4.8 13.8 6.1 14.8 8 14.8C9.6 14.8 10.7 13.9 10.8 12.4H8.1V11.3H12.2C12.3 14.1 10.7 16 8 16C5.3 16 3.4 14.4 3.4 12.2C3.4 9.9 5.4 8.3 8.1 8.3C9.5 8.3 10.6 8.8 11.4 9.5L10.4 10.2Z"
      fill="#FFFFFF"
    />
    <path
      d="M16.9 16C14.7 16 13.2 14.5 13.2 12.2C13.2 9.9 14.7 8.4 16.9 8.4C19.1 8.4 20.6 9.9 20.6 12.2C20.6 14.5 19.1 16 16.9 16ZM16.9 14.7C18.3 14.7 19.2 13.7 19.2 12.2C19.2 10.7 18.3 9.7 16.9 9.7C15.5 9.7 14.6 10.7 14.6 12.2C14.6 13.7 15.5 14.7 16.9 14.7Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const RestApiLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="2.5" y="3.5" width="19" height="17" rx="4" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M8.5 8.5C7.4 8.5 7 9.1 7 10V11C7 11.6 6.4 12 5.8 12C6.4 12 7 12.4 7 13V14C7 14.9 7.4 15.5 8.5 15.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M15.5 8.5C16.6 8.5 17 9.1 17 10V11C17 11.6 17.6 12 18.2 12C17.6 12 17 12.4 17 13V14C17 14.9 16.6 15.5 15.5 15.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path d="M13 8.5L11 15.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const SupabaseLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M13.5 21.3C12.8 22.1 11.4 21.6 11.4 20.5V13.8H4.6C3.5 13.8 2.9 12.5 3.6 11.7L10.8 2.7C11.5 1.9 12.9 2.4 12.9 3.5V10.2H19.4C20.5 10.2 21.1 11.5 20.4 12.3L13.5 21.3Z"
      fill="#3ECF8E"
    />
  </svg>
);

export const PostgreSqlLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M16.8 4.2C14.7 3.1 12.4 3.5 12 4.3C11.6 3.5 9.3 3.1 7.2 4.2C4.5 5.6 3.3 8.9 4.5 12.4C5.4 15 7.4 16.4 9.5 16.4C9.5 18.2 9.8 20.5 11.5 20.8C13.1 21 13.5 19.3 13.5 17.5C15.8 17.3 18.3 15.6 19.4 12.4C20.6 8.9 19.4 5.6 16.8 4.2Z"
      stroke="#336791"
      strokeWidth="1.8"
      fill="rgba(51,103,145,0.22)"
    />
    <circle cx="9.2" cy="9.2" r="1" fill="#FFFFFF" />
    <circle cx="14.8" cy="9.2" r="1" fill="#FFFFFF" />
    <path d="M12 12V19.5" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const DockerLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="6" y="7" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <rect x="9.6" y="7" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <rect x="9.6" y="4" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <rect x="6" y="10" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <rect x="9.6" y="10" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <rect x="13.2" y="10" width="3" height="2.6" rx="0.4" fill="#2496ED" />
    <path
      d="M2.5 13.6H18.2C19.2 13.6 20.6 13 21.5 11.8C21.8 14.1 20.7 16.2 19 17.6C16.9 19.2 14 20 10.6 20C5.6 20 2.5 17.2 2.5 13.6Z"
      fill="#2496ED"
    />
  </svg>
);

export const SlackLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M6 15a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2v5a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-5zm2-8a2 2 0 1 1-2-2 2 2 0 0 1 2 2v2zm0 1a2 2 0 0 1 2 2 2 2 0 0 1-2 2H4a2 2 0 0 1-2-2 2 2 0 0 1 2-2h5zm8-2a2 2 0 1 1 2 2h-2V6zm-1 0a2 2 0 0 1-2 2 2 2 0 0 1-2-2V1a2 2 0 0 1 2-2 2 2 0 0 1 2 2v5zm-2 8a2 2 0 1 1 2 2 2 2 0 0 1-2-2v-2zm0-1a2 2 0 0 1-2-2 2 2 0 0 1 2-2h5a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-5z"
      fill="#E01E5A"
    />
  </svg>
);

export const NotionLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path d="M4.459 4.208c.746.606 1.026.56 2.428.466l11.394-.84c1.12-.093 1.587.373 1.307 1.493l-1.96 7.747c-.28 1.12-.84 1.4-1.96 1.493l-11.207.84c-1.12.093-1.493-.373-1.213-1.493l2.053-8.106c.28-1.12.42-1.213-.842-1.586zm4.108 3.548c-.467 0-.747.28-.84.747l-1.027 4.108c-.093.467.093.747.56.747.467 0 .747-.28.84-.747l1.027-4.108c.093-.467-.093-.747-.56-.747zm4.387 0c-.467 0-.747.28-.84.747l-1.027 4.108c-.093.467.093.747.56.747.467 0 .747-.28.84-.747l1.027-4.108c.093-.467-.093-.747-.56-.747z" />
  </svg>
);

export const LinearLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M3.24 13.9a9.96 9.96 0 0 1-.24-2.18c0-5.52 4.48-10 10-10 2.22 0 4.27.73 5.92 1.95L3.24 13.9zm2.44 3.73L17.63 5.68A9.97 9.97 0 0 1 21 11.72c0 5.52-4.48 10-10 10-1.94 0-3.76-.55-5.32-1.54v-.55z"
      fill="currentColor"
    />
  </svg>
);

export const StripeLogoIcon: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C17.652.84 15.08 0 12.332 0 6.666 0 2.76 3.01 2.76 7.828c0 5.097 4.148 6.574 7.643 7.88 2.378.89 3.187 1.574 3.187 2.531 0 .979-.842 1.526-2.279 1.526-2.583 0-5.467-1.171-7.248-2.172L3.14 21.2C5.352 22.38 8.653 23 11.455 23c6.028 0 9.805-2.827 9.805-7.852 0-5.267-4.149-6.726-7.284-7.998z"
      fill="#635BFF"
    />
  </svg>
);

export const TECH_ICON_MAP: Record<string, React.FC<IconProps>> = {
  google: GoogleLogoIcon,
  github: GitHubLogoIcon,
  slack: SlackLogoIcon,
  notion: NotionLogoIcon,
  linear: LinearLogoIcon,
  stripe: StripeLogoIcon,
  supabase: SupabaseLogoIcon,
  postgresql: PostgreSqlLogoIcon,
  nodejs: NodeJsLogoIcon,
  nextjs: NextJsLogoIcon,
  express: ExpressLogoIcon,
  python: PythonLogoIcon,
  go: GoLogoIcon,
  docker: DockerLogoIcon,
  rest: RestApiLogoIcon,
};
