import { useState } from "react";
import { useListJobs, useListApplications, useUpdateApplicationStage } from "@workspace/api-client-react";
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd";
import { Link } from "wouter";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { getListApplicationsQueryKey } from "@workspace/api-client-react";

const STAGES = [
  { id: "applied", label: "Applied", color: "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700" },
  { id: "screening", label: "Screening", color: "bg-blue-50 dark:bg-blue-900/20 border-blue-100 dark:border-blue-900/50" },
  { id: "interview", label: "Interview", color: "bg-purple-50 dark:bg-purple-900/20 border-purple-100 dark:border-purple-900/50" },
  { id: "selected", label: "Selected", color: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-100 dark:border-emerald-900/50" },
  { id: "rejected", label: "Rejected", color: "bg-red-50 dark:bg-red-900/20 border-red-100 dark:border-red-900/50" },
];

export default function Pipeline() {
  const { data: jobs, isLoading: isJobsLoading } = useListJobs({ status: "published" });
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  
  const { data: applications, isLoading: isAppsLoading } = useListApplications(
    selectedJobId ? { jobId: selectedJobId } : {},
    { query: { enabled: true, queryKey: getListApplicationsQueryKey(selectedJobId ? { jobId: selectedJobId } : {}) } }
  );

  const updateStage = useUpdateApplicationStage();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    
    const sourceStage = result.source.droppableId;
    const destStage = result.destination.droppableId;
    const appIdStr = result.draggableId;
    
    if (sourceStage === destStage) return;

    // Optimistically update the UI is tricky without full local state,
    // so we'll just rely on the fast mutation and refetch.
    
    updateStage.mutate(
      { id: parseInt(appIdStr, 10), data: { stage: destStage as any } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListApplicationsQueryKey(selectedJobId ? { jobId: selectedJobId } : {}) });
        },
        onError: (err: any) => {
          toast({ variant: "destructive", title: "Error moving candidate", description: err.message });
        }
      }
    );
  };

  // Group applications by stage
  const columns = STAGES.map(stage => {
    return {
      ...stage,
      items: applications?.filter(app => app.application.stage === stage.id) || []
    };
  });

  return (
    <div className="h-[calc(100vh-120px)] flex flex-col">
      <div className="flex items-center justify-between mb-6 flex-shrink-0">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Pipeline View</h2>
          <p className="text-muted-foreground">Drag and drop candidates across stages.</p>
        </div>
        <div className="w-[300px]">
          {isJobsLoading ? <Skeleton className="h-10 w-full" /> : (
            <Select 
              value={selectedJobId ? String(selectedJobId) : "all"} 
              onValueChange={(val) => setSelectedJobId(val === "all" ? null : parseInt(val, 10))}
            >
              <SelectTrigger>
                <SelectValue placeholder="All Jobs" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Jobs</SelectItem>
                {jobs?.map(job => (
                  <SelectItem key={job.id} value={String(job.id)}>{job.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden">
        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="flex h-full gap-4 pb-4 min-w-[1000px]">
            {isAppsLoading ? (
              STAGES.map(s => (
                <div key={s.id} className="w-[300px] flex flex-col bg-muted/30 rounded-lg border p-3">
                  <Skeleton className="h-6 w-24 mb-4" />
                  <Skeleton className="h-24 w-full mb-2" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ))
            ) : (
              columns.map(col => (
                <div key={col.id} className={`w-[320px] flex flex-col rounded-lg border ${col.color} flex-shrink-0`}>
                  <div className="p-3 border-b flex justify-between items-center font-medium bg-white/50 dark:bg-black/20 rounded-t-lg">
                    <span>{col.label}</span>
                    <Badge variant="secondary" className="rounded-full">{col.items.length}</Badge>
                  </div>
                  
                  <Droppable droppableId={col.id}>
                    {(provided) => (
                      <div 
                        {...provided.droppableProps} 
                        ref={provided.innerRef}
                        className="flex-1 p-2 overflow-y-auto space-y-2 min-h-[150px]"
                      >
                        {col.items.map((app, index) => (
                          <Draggable key={app.application.id} draggableId={String(app.application.id)} index={index}>
                            {(provided, snapshot) => (
                              <div
                                ref={provided.innerRef}
                                {...provided.draggableProps}
                                {...provided.dragHandleProps}
                                style={{
                                  ...provided.draggableProps.style,
                                }}
                              >
                                <Card className={`p-3 shadow-sm border cursor-grab active:cursor-grabbing hover:border-primary/50 transition-colors ${snapshot.isDragging ? 'shadow-lg ring-2 ring-primary ring-opacity-50 rotate-2 scale-105' : ''}`}>
                                  <div className="flex justify-between items-start mb-2">
                                    <div className="flex items-center gap-2">
                                      <Avatar className="h-8 w-8">
                                        <AvatarImage src={app.candidate.avatarUrl || ""} />
                                        <AvatarFallback className="text-[10px]">{app.candidate.name.substring(0,2)}</AvatarFallback>
                                      </Avatar>
                                      <div>
                                        <Link href={`/candidates/${app.candidate.id}`} className="text-sm font-semibold hover:text-primary hover:underline line-clamp-1 block">
                                          {app.candidate.name}
                                        </Link>
                                        <div className="text-[10px] text-muted-foreground line-clamp-1">
                                          {app.candidate.currentTitle || 'No title'}
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                  
                                  <div className="flex justify-between items-end mt-3">
                                    <div className="text-[10px] max-w-[120px] truncate bg-muted/50 px-1.5 py-0.5 rounded text-muted-foreground">
                                      {app.job.title}
                                    </div>
                                    <div className={`text-xs font-bold ${
                                      app.application.score >= 80 ? 'text-emerald-600' : 
                                      app.application.score >= 60 ? 'text-amber-600' : 'text-muted-foreground'
                                    }`}>
                                      {app.application.score}%
                                    </div>
                                  </div>
                                </Card>
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              ))
            )}
          </div>
        </DragDropContext>
      </div>
    </div>
  );
}
