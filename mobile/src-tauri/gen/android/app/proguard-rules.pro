# What WorkManager makes by its name: its database, its workers and how their input is merged. Their own rules keep the
# classes but, since Android's build tools 9, not the constructors, and the app then stops as it starts.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.ListenableWorker { <init>(android.content.Context, androidx.work.WorkerParameters); }
-keep class * extends androidx.work.InputMerger { <init>(); }

# A crash in the log says where.
-keepattributes SourceFile,LineNumberTable
