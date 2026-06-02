import type { ParsedResumeData } from "@workspace/db";

const FIRST_PARAGRAPHS = [
  "We are seeking an exceptional",
  "Join our growing team as a",
  "Our company is hiring an experienced",
];

export function generateJobDescription(input: {
  title: string;
  seniority?: string | null;
  skills: string[];
}): string {
  const lead = FIRST_PARAGRAPHS[input.title.length % FIRST_PARAGRAPHS.length];
  const seniority = input.seniority ?? "mid-level";
  const skillsLine = input.skills.length
    ? input.skills.join(", ")
    : "modern engineering practices";
  return `${lead} ${seniority} ${input.title} to help shape the future of our product organization.

About the role
You will collaborate closely with cross-functional partners across product, design, and engineering. Your work will directly impact roadmaps, customer outcomes, and the technical foundation we are building for the next decade.

What you will do
- Lead the design, implementation, and delivery of high-impact initiatives end to end
- Partner with senior stakeholders to translate ambiguous problems into shipped solutions
- Mentor teammates, raise the engineering bar, and contribute to a culture of craftsmanship
- Own quality, observability, and operational excellence in everything you ship

What we are looking for
- Strong, demonstrable experience as a ${input.title}
- Hands-on expertise in ${skillsLine}
- A bias for action, clear written communication, and a track record of taking ideas from zero to one
- The ability to navigate ambiguity and bring others along with you

Why you'll love it here
- A talented, mission-driven team that genuinely enjoys working together
- Generous compensation, equity, and benefits
- Remote-friendly with quarterly in-person offsites
- Real ownership of the problems you choose to solve`;
}

const SKILL_BANK = [
  "JavaScript",
  "TypeScript",
  "React",
  "Node.js",
  "Python",
  "Go",
  "Rust",
  "Kubernetes",
  "AWS",
  "GCP",
  "Terraform",
  "PostgreSQL",
  "Redis",
  "GraphQL",
  "REST APIs",
  "System Design",
  "Distributed Systems",
  "CI/CD",
  "Docker",
  "Microservices",
  "Next.js",
  "Vue",
  "Tailwind CSS",
  "Figma",
  "Product Strategy",
  "Agile",
  "Scrum",
  "OKRs",
  "Data Modeling",
  "Machine Learning",
];

export function parseResume(input: {
  resumeText?: string | null;
  currentTitle?: string | null;
  currentCompany?: string | null;
}): ParsedResumeData {
  const text = (input.resumeText ?? "").toLowerCase();
  const detected = SKILL_BANK.filter((s) => text.includes(s.toLowerCase()));
  const fallback = SKILL_BANK.slice(0, 6);
  const skills = detected.length >= 3 ? detected : fallback;
  const yoe = Math.min(15, Math.max(2, Math.round(text.length / 400) || 5));
  const currentYear = new Date().getFullYear();
  return {
    skills,
    yearsOfExperience: yoe,
    education: [
      {
        degree: "B.Tech, Computer Science",
        institution: "Indian Institute of Technology",
        year: currentYear - yoe - 4,
      },
    ],
    workHistory: [
      {
        title: input.currentTitle ?? "Software Engineer",
        company: input.currentCompany ?? "Confidential",
        startYear: currentYear - Math.min(yoe, 4),
        endYear: null,
      },
      {
        title: "Software Engineer",
        company: "Acme Corp",
        startYear: currentYear - yoe,
        endYear: currentYear - Math.min(yoe, 4),
      },
    ],
  };
}

export function computeMatchScore(
  candidateSkills: string[],
  jobSkills: string[],
  candidateYoe: number,
  jobMinYoe: number,
): number {
  if (jobSkills.length === 0) return 70;
  const candSet = new Set(candidateSkills.map((s) => s.toLowerCase()));
  const matched = jobSkills.filter((s) => candSet.has(s.toLowerCase())).length;
  const skillScore = Math.round((matched / jobSkills.length) * 80);
  const yoeBonus = candidateYoe >= jobMinYoe ? 20 : Math.max(0, 20 - (jobMinYoe - candidateYoe) * 5);
  return Math.min(100, Math.max(15, skillScore + yoeBonus));
}

const SUMMARY_TEMPLATES = [
  "Strong technical screen. Candidate demonstrated solid fundamentals and asked thoughtful questions about the team.",
  "Excellent culture fit. Candidate is motivated by impact and has experience scaling teams from 5 to 30+ engineers.",
  "Promising profile but compensation expectations are above the band. Worth a follow-up with the hiring manager.",
  "Candidate is exploring multiple offers. Decision expected within 10 days. Recommend fast-tracking the loop.",
];

const KEY_POINTS = [
  ["Deep experience with the target stack", "Open to relocation", "Available in 4 weeks"],
  ["Looking for staff-level scope", "Strong systems thinking", "Comp expectations on the higher end"],
  ["Recently led a 0→1 product launch", "Direct experience in our domain", "Excited about the mission"],
  ["Has competing offer from a FAANG", "Prefers remote-first", "Wants visibility into roadmap"],
];

export function summarizeCall(input: { title: string; transcript?: string | null }) {
  const seed = (input.title.length + (input.transcript?.length ?? 0)) % SUMMARY_TEMPLATES.length;
  const sentiments = ["positive", "neutral", "positive", "neutral"] as const;
  return {
    summary: SUMMARY_TEMPLATES[seed],
    keyPoints: KEY_POINTS[seed],
    sentiment: sentiments[seed],
  };
}
