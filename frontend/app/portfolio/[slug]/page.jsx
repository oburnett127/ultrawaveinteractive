import { notFound } from "next/navigation";
import ProjectDetail from "@/components/portfolio/ProjectDetail.jsx";
import { projects } from "@/components/portfolio/projects.js";

export const dynamicParams = false;
export function generateStaticParams() {
  return projects.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const project = projects.find((entry) => entry.slug === slug);
  if (!project) notFound();
  return { title: project.title, description: project.description, alternates: { canonical: `https://ultrawaveinteractive.com/portfolio/${slug}` } };
}
export default async function ProjectPage({ params }) {
  const { slug } = await params;
  const project = projects.find((entry) => entry.slug === slug);
  if (!project) notFound();
  return <ProjectDetail project={project} />;
}
