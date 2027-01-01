CREATE TABLE "chat_conversation" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"participant_a_id" text,
	"participant_b_id" text,
	"participant_a_name" text,
	"participant_b_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_message_at" timestamp (3),
	CONSTRAINT "chat_conversation_kind_check" CHECK ("chat_conversation"."kind" in ('shared', 'direct')),
	CONSTRAINT "chat_conversation_shared_has_no_participants" CHECK ("chat_conversation"."kind" <> 'shared' or ("chat_conversation"."participant_a_id" is null and "chat_conversation"."participant_b_id" is null)),
	CONSTRAINT "chat_conversation_participant_order" CHECK ("chat_conversation"."participant_a_id" collate "C" < "chat_conversation"."participant_b_id" collate "C")
);
--> statement-breakpoint
CREATE TABLE "chat_message" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"sender_id" text,
	"sender_name" text NOT NULL,
	"body" text NOT NULL,
	"request_id" text NOT NULL,
	"created_at" timestamp (3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_read" (
	"conversation_id" text NOT NULL,
	"user_id" text NOT NULL,
	"last_read_at" timestamp (3) NOT NULL,
	CONSTRAINT "chat_read_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_participant_a_id_user_id_fk" FOREIGN KEY ("participant_a_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_participant_b_id_user_id_fk" FOREIGN KEY ("participant_b_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_sender_id_user_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read" ADD CONSTRAINT "chat_read_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read" ADD CONSTRAINT "chat_read_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_shared_unique" ON "chat_conversation" USING btree ("workspace_id") WHERE "chat_conversation"."kind" = 'shared';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_direct_unique" ON "chat_conversation" USING btree ("workspace_id","participant_a_id","participant_b_id") WHERE "chat_conversation"."kind" = 'direct';--> statement-breakpoint
CREATE INDEX "chat_conversation_participant_a_idx" ON "chat_conversation" USING btree ("participant_a_id");--> statement-breakpoint
CREATE INDEX "chat_conversation_participant_b_idx" ON "chat_conversation" USING btree ("participant_b_id");--> statement-breakpoint
CREATE INDEX "chat_message_conversation_created_idx" ON "chat_message" USING btree ("conversation_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_message_sender_request_unique" ON "chat_message" USING btree ("sender_id","request_id");--> statement-breakpoint
CREATE INDEX "chat_read_userId_idx" ON "chat_read" USING btree ("user_id");