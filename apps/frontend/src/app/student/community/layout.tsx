/** The app shell already supplies the sidebar offset, page padding and bottom-nav clearance. */
export default function CommunityLayout({ children }: { children: React.ReactNode }) {
  return <div className="w-full min-w-0">{children}</div>;
}
