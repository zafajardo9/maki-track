CREATE TABLE "chat_file" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"object_key" text NOT NULL,
	"image_kit_file_id" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "chat_file_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
ALTER TABLE "chat_file" ADD CONSTRAINT "chat_file_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_file" ADD CONSTRAINT "chat_file_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_file_conversationId_idx" ON "chat_file" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "chat_file_createdBy_idx" ON "chat_file" USING btree ("created_by");