# Audio

Displays and plays audio waveforms from RawAudio and CompressedAudio topics.

Supported messages: `foxglove_msgs/RawAudio`, `foxglove_msgs/msg/RawAudio`, `foxglove.RawAudio`, `foxglove::RawAudio`, and the matching CompressedAudio schemas.

Raw formats: `pcm-s16`, `g711-alaw`, `g711-ulaw`. Compressed formats: `opus`, `mp4a.40.2`, and G.726 at 16, 24, 32, or 40 kbps with RFC 3551 or AAL2 packing.

Set the topic, waveform color, volume, mute, and preserve pitch. Window size applies to live sources. Audio follows the playback playhead. Turn off Preserve pitch to resample and let pitch change with speed.
