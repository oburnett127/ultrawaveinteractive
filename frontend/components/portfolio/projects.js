const nsdoScreenshots = [
  {
    src: "/images/nsdologin.webp",
    alt: "NSDO Asset Management and Inventory login screen.",
    width: 417,
    height: 779,
    group: "mobile",
  },
  {
    src: "/images/nsdoeditprofilescreen.webp",
    alt: "NSDO AMI edit user profile screen.",
    width: 437,
    height: 766,
    group: "mobile",
  },
  {
    src: "/images/nsdosidebarmenuopen.webp",
    alt: "NSDO AMI sidebar menu opened.",
    width: 258,
    height: 360,
    group: "mobile",
  },
  {
    src: "/images/nsdoallusersdashboard.webp",
    alt: "NSDO AMI all users management dashboard.",
    width: 1660,
    height: 635,
    group: "desktop",
  },
  {
    src: "/images/nsdoadmindashboard.webp",
    alt: "NSDO AMI admin dashboard.",
    width: 1911,
    height: 870,
    group: "desktop",
  },
  {
    src: "/images/nsdouseractivitylogs.webp",
    alt: "NSDO AMI user activity log screen.",
    width: 1639,
    height: 853,
    group: "desktop",
  },
  {
    src: "/images/nsdouserdatacsv.webp",
    alt: "CSV file showing NSDO AMI user data.",
    width: 1721,
    height: 383,
    group: "desktop",
  },
];

const features = [
  {
    title: "Administrative dashboard",
    description:
      "Quick access to the application's functionality.",
  },
  {
    title: "User account management",
    description:
      "Add, edit, activate, deactivate, unlock, and delete user accounts.",
  },
  {
    title: "User activity logs",
    description:
      "View actions performed by users and actions performed on their accounts.",
  },
  {
    title: "CSV import and export",
    description:
      "Upload and download user account data.",
  },
];


const conceptDefinitions = [
  { slug: "evergreen", title: "Evergreen Outdoor Living", industry: "Landscaping", description: "An inviting outdoor living concept with natural colors, clear service storytelling, and space to showcase landscape design." },
  { slug: "blackwell", title: "Blackwell & Sterling LLP", industry: "Law Firm", description: "A composed law firm concept with restrained typography, structured practice areas, and a clear path to consultation." },
  { slug: "sorella", title: "Sorella Italian Kitchen & Wine Bar", industry: "Restaurant", description: "A warm restaurant concept that brings Italian dining, seasonal menus, and the wine bar experience into focus." },
];
const positions = ["Homepage hero", "Homepage section 1", "Homepage section 2", "Homepage section 3", "Homepage section 4", "Homepage"];
export const conceptProjects = conceptDefinitions.map((project) => ({
  ...project,
  label: "AI-Assisted Concept Design",
  screenshots: positions.map((position, index) => ({
    src: `/portfolio/${project.slug}/${index === 0 ? "hero-desktop" : index === 5 ? "homepage-mobile" : `section-${index}-desktop`}.webp`,
    alt: `${project.title} — ${position}, ${index === 5 ? "mobile" : "desktop"} concept placeholder`,
    caption: `${position} — ${index === 5 ? "mobile" : "desktop"}`,
    width: index === 5 ? 390 : 1440,
    height: index === 5 ? 844 : 900,
    group: index === 5 ? "mobile" : "desktop",
  })),
}));
export const nsdoProject = {
  slug: "nsdo",
  title: "New Way and Social Development Organization",
  industry: "Non-profit · Web application",
  label: "Web application",
  description: "Asset Management and Inventory System for New Way Social Development Organization (non-profit).",
  features,
  screenshots: [
    nsdoScreenshots[4],
    ...nsdoScreenshots.filter((image, index) => image.group === "desktop" && index !== 4),
    ...nsdoScreenshots.filter((image) => image.group === "mobile"),
  ],
};
export const projects = [...conceptProjects, nsdoProject];
