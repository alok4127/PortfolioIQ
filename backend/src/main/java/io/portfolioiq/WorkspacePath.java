package io.portfolioiq;

import org.h2.store.fs.FilePathWrapper;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

/** Disk-backed H2 path for local workspaces. H2 retains its own file locking. */
public final class WorkspacePath extends FilePathWrapper {
    @Override public String getScheme() { return "workspace"; }

    @Override public boolean canWrite() {
        if (super.canWrite()) return true;
        if (java.io.File.separatorChar != '\\' || !getBase().isRegularFile()
                || !"file".equals(getBase().getScheme())) return false;
        // On restricted Windows tokens, Files.isWritable can disagree with a real open.
        // No CREATE or TRUNCATE option: the file must already exist and allow writes.
        try (var channel = FileChannel.open(Path.of(getBase().toString()), StandardOpenOption.WRITE)) {
            return channel.isOpen();
        } catch (IOException | SecurityException denied) {
            return false;
        }
    }
}
