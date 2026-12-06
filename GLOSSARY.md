# Local video editing

The editor lets a user arrange portions of a recording on a project timeline and export the result as a standalone video.

## Language

**Source time**  
A position in the original recording. A cut leaves the source time of every retained frame unchanged.

**Project time**  
A position in the edited sequence. After the reference cut, project time 00:23:10 corresponds to **source time** 00:23:20.

**Segment**  
A continuous interval of the original recording retained on the timeline. Its start is included and its end is excluded.

**Requested cut**  
The interval the user selects for removal from the project. Its endpoints express the edit the user wants.

**Export boundaries**  
The endpoints used to produce the standalone file. When fast export needs to adjust a **requested cut**, these endpoints describe the change the user is being asked to accept.

**Project save**  
A record of the source reference and edit decisions that lets the user reopen the timeline.

**Standalone export**  
A playable media file containing the edited sequence that can be opened independently of the project and source recording.
