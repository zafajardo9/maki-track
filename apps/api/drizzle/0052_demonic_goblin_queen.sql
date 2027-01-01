CREATE TABLE "chat_member" (
	"conversation_id" text NOT NULL,
	"workspace_member_id" text NOT NULL,
	"joined_at" timestamp (3) NOT NULL,
	CONSTRAINT "chat_member_conversation_id_workspace_member_id_pk" PRIMARY KEY("conversation_id","workspace_member_id")
);
--> statement-breakpoint
ALTER TABLE "chat_conversation" DROP CONSTRAINT "chat_conversation_kind_check";--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD COLUMN "project_id" text;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_workspace_member_id_workspace_member_id_fk" FOREIGN KEY ("workspace_member_id") REFERENCES "public"."workspace_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_member_workspace_member_idx" ON "chat_member" USING btree ("workspace_member_id");--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_project_unique" ON "chat_conversation" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "chat_conversation_workspace_idx" ON "chat_conversation" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_group_has_name" CHECK (("chat_conversation"."kind" = 'group') = ("chat_conversation"."name" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_project_has_project" CHECK (("chat_conversation"."kind" = 'project') = ("chat_conversation"."project_id" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_kind_check" CHECK ("chat_conversation"."kind" in ('shared', 'direct', 'group', 'project'));